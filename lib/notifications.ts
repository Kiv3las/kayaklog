import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Day, Settings } from './types';
import { todayISO } from './dates';
import i18n from './i18n';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function requestPermission(): Promise<boolean> {
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

// Returns the current notification permission state without prompting the
// user. Used to detect when iOS has revoked permissions outside the app so
// we can keep the in-app toggle in sync with reality.
export async function hasPermission(): Promise<boolean> {
  const { status } = await Notifications.getPermissionsAsync();
  return status === 'granted';
}

export async function scheduleDaily(hour: number, minute: number): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: i18n.t('notif.title'),
      body: i18n.t('notif.body'),
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
    },
  });
}

export async function cancelAll(): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
}

export async function refreshNotificationSchedule(
  settings: Settings,
  days: Day[]
): Promise<void> {
  await cancelAll();
  if (!settings.notifEnabled) return;

  const today = todayISO();
  const remoHoy = days.some((d) => d.date === today);
  if (remoHoy) return;

  const [h, m] = settings.notifTime.split(':').map(Number);
  await scheduleDaily(h, m);
}

// Dirección a la que el servidor le manda notificaciones a este teléfono. La da
// Expo, así que falla sin conexión.
export async function pushToken(): Promise<string> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('flow-alerts', {
      name: i18n.t('alerts.list'), importance: Notifications.AndroidImportance.HIGH,
    });
  }
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId: Constants.expoConfig?.extra?.eas?.projectId });
  return data;
}

// Al cerrar sesión, para que no lleguen aquí los avisos de esa cuenta. No necesita
// conexión: el servidor se entera en el próximo envío. Sin apagar el registro
// automático, la librería volvería a inscribir el teléfono al abrir la app. El
// recordatorio diario lo programa el teléfono y no pasa por aquí.
export async function stopPush(): Promise<void> {
  await Notifications.setAutoServerRegistrationEnabledAsync(false);
  await Notifications.unregisterForNotificationsAsync();
}
