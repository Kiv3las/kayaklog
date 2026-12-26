// Un mismo río escrito de varias formas ("Trancura", "trancura ", "Río
// Trancura") es un solo río. Los nombres guardados no se tocan: se agrupan al
// leerlos, así que corregir una regla aquí nunca altera el registro.

export function cleanRiverName(name: string): string {
  return name.replace(/\s+/g, ' ').trim();
}

// Letras que NFD no descompone y que aparecen en ríos europeos.
const SPECIAL: Record<string, string> = { ł: 'l', ø: 'o', đ: 'd', ß: 'ss', æ: 'ae', œ: 'oe' };

// Sin tildes, mayúsculas ni signos, para comparar y buscar. Conserva otros
// alfabetos: solo quita signos conocidos en vez de todo lo que no sea a-z.
export function foldText(text: string): string {
  let out = text.toLowerCase();
  if (/[^\x00-\x7f]/.test(out)) {
    out = out.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[łøđßæœ]/g, (c) => SPECIAL[c]);
  }
  return out.replace(/[\s.,;:()[\]/'’"·_-]+/g, ' ').trim();
}

// Nombre comparable sin la palabra genérica: "Río Fuy" → "fuy". En noruego va
// pegada al final y cambia con el dialecto: "Raundalselva" y "Raundalselvi" son
// el mismo río.
export function riverCore(name: string): string {
  return foldText(name)
    .replace(/^(?:the )?(?:rio|river|riviere|fiume) (?=.)/, '')
    .replace(/^(.+) river$/, '$1')
    .replace(/^(.{3,}?)(?:s| )?elv(?:a|i|en)?$/, '$1');
}

// "Colorado (Maipo)" → "Colorado": el paréntesis solo aclara cuál es.
export const baseName = (name: string) => name.replace(/\s*\(.*\)\s*$/, '');

// Identidad de un río: su nombre más el país.
export function riverKey(name: string, country = ''): string {
  return `${riverCore(name)}|${country}`;
}

// Cómo mostrar un río anotado de varias formas: la más usada y, en empate, la
// primera vista (los días vienen del más nuevo al más antiguo).
export function preferredName(spellings: Map<string, number>): string {
  let best = '';
  let uses = 0;
  for (const [name, count] of spellings) {
    if (count > uses) { best = name; uses = count; }
  }
  return best;
}
