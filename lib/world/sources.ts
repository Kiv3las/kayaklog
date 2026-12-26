import { SOURCES } from '../../supabase/functions/_shared/sources';

// Las redes viven junto al servidor porque los avisos de caudal también las
// consultan. El teléfono solo cambia cómo se le pregunta a Noruega (./nve, que se
// carga recién al usarlo: arrastra la sesión de Supabase).
SOURCES.nve.load = (id, from, to) => (require('./nve') as typeof import('./nve')).loadNve(id, from, to);

export * from '../../supabase/functions/_shared/sources';
