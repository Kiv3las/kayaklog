import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Pressable, TextInput, Platform,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useApp } from '../../lib/AppContext';
import { useTheme } from '../../lib/themeContext';
import type { Colors } from '../../constants/theme';
import { spacing, radius } from '../../constants/theme';
import { summarize, type SavedSummary } from '../../lib/celebration';
import { addDaysToISO, formatDisplayDate, isoFromDate, parseDateISO, todayISO } from '../../lib/dates';
import { fetchStationsWithLatest, loadCachedStations, type StationCurrent } from '../../lib/flows';
import {
  blankForm, dayFromForm, emptyRiver, formFromDay, isBlank, knownRivers, mergeIntoDay, newDayId, riverFromHistory,
  withRiver, type FormRiver, type LogDraft,
} from '../../lib/logForm';
import { clearLogIntent, takeLogRequest, useLogIntent } from '../../lib/logIntent';
import { refreshNotificationSchedule } from '../../lib/notifications';
import { riverKey } from '../../lib/riverNames';
import { loadDraft, saveDraft } from '../../lib/storage';
import type { Day } from '../../lib/types';
import { useFlowClock } from '../../lib/useFlowClock';
import { useYearGoals } from '../../lib/goalStore';
import { goalAfter, type GoalProgress } from '../../lib/yearGoal';
import Chip from '../../components/Chip';
import ConfirmDialog from '../../components/ConfirmDialog';
import RiverCard from '../../components/RiverCard';
import SavedOverlay from '../../components/SavedOverlay';

// La pestaña queda montada entre visitas: la llave decide cuándo empezar de
// nuevo. Un registro nuevo se conserva hasta guardarlo; cada edición parte del
// día guardado.
export default function AddScreen() {
  const intent = useLogIntent();
  const router = useRouter();
  const { days, isLoading, user } = useApp();
  const day = intent.editId ? days.find((d) => d.id === Number(intent.editId)) : undefined;

  // El día por editar ya no existe: se borró aquí o en otro teléfono.
  const gone = !!intent.editId && !day && !isLoading;
  useEffect(() => {
    if (!gone) return;
    clearLogIntent();
    router.back();
  }, [gone, router]);

  if (intent.editId) return day ? <LogForm key={`edit-${intent.id}`} day={day} /> : null;
  return <LogForm key={`new-${user?.id ?? 'local'}`} />;
}

function LogForm({ day }: { day?: Day }) {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const intent = useLogIntent();
  const { days, addDay, updateDay, settings, user } = useApp();
  const userId = user?.id ?? 'local';
  const editing = !!day;

  const [form, setForm] = useState<LogDraft | null>(() => (day ? formFromDay(day) : null));
  // Bajada abierta; null es todas plegadas, undefined la que corresponda.
  const [active, setActive] = useState<string | null | undefined>(undefined);
  const [resumed, setResumed] = useState(false);
  const [calendar, setCalendar] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saved, setSaved] = useState<{ summary: SavedSummary; date: string; goal: GoalProgress | null } | null>(null);
  const goals = useYearGoals();
  const saving = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const known = useMemo(() => knownRivers(days), [days]);

  // ── Estaciones de Chile ──
  const [dga, setDga] = useState<StationCurrent[] | null>(null);
  const [dgaFailed, setDgaFailed] = useState(false);
  const loadDga = useCallback(() => {
    fetchStationsWithLatest().then(
      (items) => { setDga(items); setDgaFailed(false); },
      () => setDgaFailed(true),
    );
  }, []);
  useEffect(() => {
    loadCachedStations().then((cached) => { if (cached) setDga((prev) => prev ?? cached); });
  }, []);
  const today = isoFromDate(new Date(useFlowClock(loadDga)));

  // ── Borrador ──
  useEffect(() => {
    if (editing) return;
    let mounted = true;
    loadDraft(userId).then((draft) => {
      if (!mounted) return;
      const pending = draft && !isBlank(draft) ? draft : null;
      setForm(pending ?? blankForm(todayISO()));
      setResumed(!!pending);
    });
    return () => { mounted = false; };
  }, [editing, userId]);

  useEffect(() => {
    if (editing || !form) return;
    const timer = setTimeout(() => saveDraft(isBlank(form) ? null : form, userId), 400);
    return () => clearTimeout(timer);
  }, [editing, form, userId]);

  // Al volver a la pestaña se avisa que quedó algo a medias.
  const current = useRef(form);
  current.current = form;
  const leftPending = useRef(false);
  useFocusEffect(useCallback(() => {
    if (leftPending.current) setResumed(true);
    return () => { leftPending.current = !!current.current && !isBlank(current.current); };
  }, []));

  // La app puede quedar abierta de un día para otro con el formulario vacío.
  useEffect(() => {
    if (!editing) setForm((f) => (f && isBlank(f) ? { ...f, date: today } : f));
  }, [editing, today]);

  // Lo que pide el botón que abrió el formulario: un río, un día o nada. En
  // blanco parte siempre de hoy, no de la fecha que quedó de la visita anterior.
  const ready = form !== null;
  const answered = useRef(0);
  useEffect(() => {
    const base = current.current;
    if (!ready || editing || !base || answered.current === intent.id) return;
    answered.current = intent.id;
    const asked = takeLogRequest();
    const start = { ...base, date: asked.date ?? (isBlank(base) ? todayISO() : base.date) };
    if (!asked.river) { setForm(start); return; }
    const river = riverFromHistory(asked.river, known);
    const next = withRiver(start, river);
    const laps = next.rivers.find((r) => riverKey(r.name, r.country) === riverKey(river.name, river.country))?.laps;
    setForm(next);
    setActive(laps?.[laps.length - 1].uid);
    setSaved(null);
  }, [ready, editing, intent.id, known]);

  const changeRiver = useCallback((uid: string, update: (river: FormRiver) => FormRiver) => {
    setForm((f) => {
      if (!f) return f;
      const rivers = f.rivers.map((r) => (r.uid === uid ? update(r) : r));
      return rivers.some((r, i) => r !== f.rivers[i]) ? { ...f, rivers } : f;
    });
  }, []);

  const restart = (date: string) => {
    setForm(blankForm(date));
    setActive(undefined);
    setResumed(false);
    setCalendar(false);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };

  const save = async () => {
    if (!form || saving.current) return;
    saving.current = true;
    try {
      const entry = dayFromForm(form, day?.id ?? newDayId());
      if (day) {
        await updateDay(entry);
        void refreshNotificationSchedule(settings, [...days.filter((d) => d.id !== day.id), entry]).catch(() => {});
        clearLogIntent();
        router.back();
        return;
      }
      const same = days.find((d) => d.date === entry.date);
      const merged = same ? mergeIntoDay(same, entry) : null;
      const after = merged ? days.map((d) => (d === same ? merged : d)) : [...days, entry];
      await (merged ? updateDay(merged) : addDay(entry));
      void saveDraft(null, userId);
      void refreshNotificationSchedule(settings, after).catch(() => {});
      setSaved({
        summary: summarize(days, after, entry), date: entry.date, goal: goalAfter(goals, days, after, entry.date, todayISO()),
      });
      restart(entry.date);
    } finally {
      saving.current = false;
    }
  };

  const leave = () => {
    if (editing) clearLogIntent();
    router.back();
  };

  const named = form?.rivers.filter((r) => r.name.trim()) ?? [];
  const lapCount = named.reduce((sum, r) => sum + r.laps.length, 0);
  // Una sola bajada parte abierta. Al editar un día con varias, eliges cuál.
  const activeLap = active !== undefined ? active : editing && lapCount > 1 ? null : form?.rivers[0]?.laps[0]?.uid ?? null;

  const addRiver = () => {
    const river = emptyRiver(named[named.length - 1]?.country);
    setForm((f) => f && { ...f, rivers: [...f.rivers, river] });
    setActive(river.laps[0].uid);
  };
  const removeRiver = (uid: string) => {
    setForm((f) => f && { ...f, rivers: f.rivers.filter((r) => r.uid !== uid) });
    setActive(undefined);
  };

  const yesterday = addDaysToISO(today, -1);
  const otherDate = form !== null && form.date !== today && form.date !== yesterday;
  const setDate = (date: string) => {
    setForm((f) => f && { ...f, date });
    setCalendar(false);
  };

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Pressable accessibilityRole="button" onPress={leave} hitSlop={10} style={styles.headerSide}>
          <Text style={styles.close}>{t(editing ? 'add.cancel' : 'add.close')}</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>{t(editing ? 'add.editDay' : 'add.newRun')}</Text>
        <View style={styles.headerSide} />
      </View>

      <ScrollView
        ref={scroll}
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + spacing.lg }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        automaticallyAdjustKeyboardInsets
      >
        {form && (
          <>
            {resumed && !isBlank(form) && (
              <View style={styles.resumed}>
                <Text style={styles.resumedText}>{t('add.unsaved')}</Text>
                <Pressable accessibilityRole="button" onPress={() => setConfirming(true)} hitSlop={10}>
                  <Text style={styles.link}>{t('add.startOver')}</Text>
                </Pressable>
              </View>
            )}

            <View style={styles.dates}>
              <Chip label={t('add.today')} selected={form.date === today} onPress={() => setDate(today)} />
              <Chip label={t('add.yesterday')} selected={form.date === yesterday} onPress={() => setDate(yesterday)} />
              <Chip
                icon="calendar-outline"
                label={otherDate ? formatDisplayDate(form.date) : t('add.otherDate')}
                selected={otherDate}
                onPress={() => setCalendar(!calendar)}
              />
            </View>
            {calendar && (
              <DateTimePicker
                value={parseDateISO(form.date)}
                mode="date"
                maximumDate={parseDateISO(today)}
                display={Platform.OS === 'ios' ? 'inline' : 'default'}
                themeVariant={isDark ? 'dark' : 'light'}
                locale={i18n.language}
                style={styles.calendar}
                onChange={(_, selected) => (selected ? setDate(isoFromDate(selected)) : setCalendar(false))}
              />
            )}

            {form.rivers.map((river) => (
              <FormRiverCard
                key={river.uid}
                river={river}
                date={form.date}
                days={days}
                known={known}
                dga={dga}
                dgaFailed={dgaFailed}
                reloadDga={loadDga}
                editing={editing}
                activeLap={activeLap}
                onActivate={setActive}
                change={changeRiver}
                scroll={scroll}
                onRemove={form.rivers.length > 1 ? () => removeRiver(river.uid) : undefined}
              />
            ))}

            {named.length === form.rivers.length && (
              <>
                <Chip icon="add" label={t('add.addRiver')} onPress={addRiver} style={styles.addRiver} />
                <View style={styles.notes}>
                  <Text style={styles.label}>{t('add.dayNotes')}</Text>
                  <TextInput
                    style={styles.notesInput}
                    value={form.notes}
                    onChangeText={(notes) => setForm((f) => f && { ...f, notes })}
                    placeholder={t('add.notesPlaceholder')}
                    placeholderTextColor={colors.textTertiary}
                    accessibilityLabel={t('add.dayNotes')}
                    maxLength={4000}
                    multiline
                  />
                </View>
              </>
            )}
          </>
        )}
      </ScrollView>

      {named.length > 0 && (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <Pressable accessibilityRole="button" onPress={save} style={({ pressed }) => [styles.save, pressed && styles.pressed]}>
            <Text style={styles.saveText}>{editing ? t('add.saveChanges') : t('add.save', { count: lapCount })}</Text>
          </Pressable>
        </View>
      )}

      <ConfirmDialog
        visible={confirming}
        title={t('add.startOverTitle')}
        message={t('add.startOverBody')}
        confirmLabel={t('add.startOver')}
        onConfirm={() => { setConfirming(false); restart(today); }}
        onCancel={() => setConfirming(false)}
      />

      {saved && (
        <SavedOverlay
          summary={saved.summary}
          date={saved.date}
          goal={saved.goal}
          onAgain={() => setSaved(null)}
          onDone={() => { setSaved(null); restart(today); router.back(); }}
        />
      )}
    </View>
  );
}

// Mantiene estable `onChange` por río (el relleno del caudal depende de él) y
// sube la tarjeta al buscar, para que el teclado no tape los resultados.
function FormRiverCard({ change, scroll, ...props }: Omit<React.ComponentProps<typeof RiverCard>, 'onChange' | 'onSearch'> & {
  change: (uid: string, update: (river: FormRiver) => FormRiver) => void;
  scroll: React.RefObject<ScrollView | null>;
}) {
  const { uid } = props.river;
  const onChange = useCallback((update: (river: FormRiver) => FormRiver) => change(uid, update), [change, uid]);
  const top = useRef(0);
  // Después del teclado: al abrirse, iOS también mueve la página.
  const showTop = () => setTimeout(() => scroll.current?.scrollTo({ y: top.current - 8, animated: true }), 300);
  return (
    <View onLayout={(e) => { top.current = e.nativeEvent.layout.y; }}>
      <RiverCard {...props} onChange={onChange} onSearch={showTop} />
    </View>
  );
}

function makeStyles(c: Colors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.bg },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: spacing.md, paddingBottom: 12, backgroundColor: c.cardBg,
      borderBottomWidth: 1, borderBottomColor: c.border,
    },
    headerSide: { width: 80 },
    title: { fontSize: 17, fontWeight: '700', color: c.textPrimary },
    close: { fontSize: 16, color: c.primary },
    scroll: { padding: spacing.md, gap: 14 },
    calendar: { alignSelf: 'center' },
    resumed: {
      flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8,
      paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.md, backgroundColor: `${c.primary}16`,
    },
    resumedText: { flexShrink: 1, fontSize: 15, color: c.textPrimary },
    link: { fontSize: 15, fontWeight: '600', color: c.primary },
    dates: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    addRiver: { alignSelf: 'flex-start' },
    notes: { gap: 6 },
    label: { fontSize: 15, fontWeight: '600', color: c.textPrimary },
    notesInput: {
      minHeight: 76, borderWidth: 1, borderColor: c.border, borderRadius: radius.md, backgroundColor: c.cardBg,
      paddingHorizontal: 12, paddingVertical: 11, fontSize: 15, color: c.textPrimary, textAlignVertical: 'top',
    },
    footer: { paddingHorizontal: spacing.md, paddingTop: 10, backgroundColor: c.cardBg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
    save: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: c.primary },
    saveText: { fontSize: 17, fontWeight: '700', color: '#fff' },
    pressed: { opacity: 0.6 },
  });
}
