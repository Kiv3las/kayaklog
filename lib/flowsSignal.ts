// Señal a nivel de módulo para abrir la pestaña Ríos directo en el segmento
// "Caudales" (p. ej. desde el carrusel del home), opcionalmente con una
// búsqueda escrita: los params de URL no son confiables entre cambios de tab.
export const flowsSignal: { openFlows: boolean; query: string } = { openFlows: false, query: '' };
