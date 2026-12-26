// Caudal App publica observaciones DGA mediante list_rivers y get_river.
// Contrato público: https://caudalapp.cl/llms-full.txt
const ENDPOINT = 'https://caudalapp.cl/mcp';
const VERSION = '2025-03-26';

interface Station { code: string; lat: number | null; lng: number | null }
interface River {
  id: string;
  cod_bna: string;
  metric_type: string;
  coords?: { lat: number; lng: number };
  current?: { caudal?: number | null; timestamp?: string | null };
}
interface RpcResponse {
  id?: number;
  error?: { message: string };
  result?: { protocolVersion?: string; isError?: boolean; content?: { type: string; text: string }[] };
}

const chileClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

// current.timestamp es la hora civil chilena de la lectura y suele venir sin zona.
// Verificar la hora de pared también descarta fechas imposibles, la hora saltada
// en primavera y la hora ambigua del cambio de otoño si la fuente omite el offset.
function observationTime(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(\.\d{1,6})?(Z|[+-]\d\d:\d\d)?$/.exec(raw);
  if (!match) return null;
  const wall = Date.parse(match[1] + 'Z');
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 19) !== match[1]) return null;
  if (match[3]) {
    const instant = Date.parse(raw);
    return Number.isFinite(instant) ? new Date(instant).toISOString() : null;
  }
  const candidates = ['-03:00', '-04:00'].map(offset => new Date(raw + offset))
    .filter(date => chileClock.format(date).replace(' ', 'T') === match[1]);
  return candidates.length === 1 ? candidates[0].toISOString() : null;
}

// Caudal usa otro dígito verificador para estas dos estaciones. Solo aceptar
// la pareja comprobada de identificadores cuando también coinciden las coordenadas.
const aliases = new Map([
  ['carhuello/09417008-K', '09417008-7'], ['liucura/09416001-6', '09416001-4'],
]);

function matchStation(river: River, stations: Station[]): Station | undefined {
  if (typeof river.cod_bna !== 'string') return;
  const bna = river.cod_bna.trim().toUpperCase();
  const exact = stations.find(s => s.code === bna);
  if (exact) return exact;
  const alias = aliases.get(`${river.id}/${bna}`);
  const matches = stations.filter(s => alias ? s.code === alias : /^\d{8}$/.test(bna) && s.code.split('-')[0] === bna);
  if (matches.length !== 1 || !river.coords) return;
  const [s] = matches;
  if (s.lat !== null && s.lng !== null && Math.abs(s.lat - river.coords.lat) < 0.002 && Math.abs(s.lng - river.coords.lng) < 0.002) return s;
}

async function rpc(body: object, session?: string): Promise<Response> {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': VERSION,
      ...(session ? { 'Mcp-Session-Id': session } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', ...body }), signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Caudal MCP HTTP ${response.status}`);
  return response;
}

async function resultFor(response: Response, id: number): Promise<NonNullable<RpcResponse['result']>> {
  const raw = await response.text();
  const messages: RpcResponse[] = response.headers.get('Content-Type')?.includes('text/event-stream')
    ? raw.split(/\r?\n\r?\n/).map(event => event.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n'))
      .filter(Boolean).map(data => JSON.parse(data))
    : [JSON.parse(raw)];
  const message = messages.find(m => m.id === id);
  if (!message?.result || message.result.isError) throw new Error(`Caudal MCP: ${message?.error?.message ?? 'respuesta de herramienta inválida'}`);
  return message.result;
}

async function callTool(name: string, args: Record<string, string>, id: number, session?: string) {
  const response = await rpc({ id, method: 'tools/call', params: { name, arguments: args } }, session);
  const result = await resultFor(response, id);
  const text = result.content?.find(item => item.type === 'text')?.text;
  if (!text) throw new Error(`Caudal MCP: ${name} sin datos`);
  return JSON.parse(text);
}

export async function fetchCaudalReadings(stations: Station[]) {
  const init = await rpc({ id: 1, method: 'initialize', params: {
    protocolVersion: VERSION, capabilities: {}, clientInfo: { name: 'KayakLog', version: '1.2' },
  } });
  const session = init.headers.get('Mcp-Session-Id') ?? undefined;
  try {
    const negotiated = await resultFor(init, 1);
    if (negotiated.protocolVersion !== VERSION) throw new Error('Caudal MCP: versión incompatible');
    await (await rpc({ method: 'notifications/initialized' }, session)).text();
    const rivers: River[] = await callTool('list_rivers', {}, 2, session);
    if (!Array.isArray(rivers)) throw new Error('Caudal MCP: catálogo inválido');
    // El catálogo resumido puede omitir San Pedro aun cuando la ficha documentada tenga lectura.
    if (stations.some(s => s.code === '10111001-K') && !rivers.some(r => r?.cod_bna === '10111001-K')) {
      try { rivers.push(await callTool('get_river', { river_id: 'san-pedro' }, 3, session)); }
      catch (err) { console.warn('[collect-flows] Caudal San Pedro:', String(err)); }
    }
    return rivers.flatMap(river => {
      if (!river || river.metric_type !== 'caudal') return [];
      const flow = river.current?.caudal;
      const ts = observationTime(river.current?.timestamp);
      const station = matchStation(river, stations);
      return station && ts && typeof flow === 'number' && Number.isFinite(flow) && flow >= 0
        ? [{ station_code: station.code, ts, flow }] : [];
    });
  } finally {
    if (session) {
      try {
        await fetch(ENDPOINT, { method: 'DELETE', headers: { 'Mcp-Session-Id': session, 'MCP-Protocol-Version': VERSION }, signal: AbortSignal.timeout(3000) });
      } catch (err) { console.warn('[collect-flows] cierre de sesión MCP:', String(err)); }
    }
  }
}
