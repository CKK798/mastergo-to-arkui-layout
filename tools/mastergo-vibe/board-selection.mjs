export const round = (value, precision = 2) => {
  const scale = 10 ** precision;
  return Math.round((value || 0) * scale) / scale;
};

export const num = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;

export function boardsOf(dump) {
  return (dump.artboards || []).filter(board => board && board.w > 0 && board.h > 0);
}

export function imageOf(paints) {
  if (!Array.isArray(paints)) return null;
  const image = paints.find(paint => paint?.vis !== false && paint?.img?.ref)?.img;
  if (!image) return null;
  return {
    ref: image.ref,
    scaleMode: image.scaleMode,
    scaleModeName: ['fill', 'fit', 'crop'][image.scaleMode] ?? 'crop',
    transform: image.transform || null,
  };
}

function isAnnotation(layer) {
  const name = layer.name || '';
  if (/^(标注|说明|切图|交互说明|红点|蓝线)/.test(name)) return true;
  const color = layer.t === 25 && layer.tp?.[0]?.c?.[0]?.color;
  return color && color.r > 0.98 && color.g < 0.02 && color.b < 0.02 &&
    (/标注|注明|说明|点击|切图|交互|注意|示意|未完成/.test(layer.txt || '') || /标注|说明|切图|交互/.test(name));
}

export function projectBoard(board) {
  const original = new Map(board.layers.map(layer => [layer.id, layer]));
  const root = original.get(board.id) || board.layers[0];
  const layers = new Map();
  const droppedOutside = [];
  let droppedAnnotations = 0;

  function visit(layer, parentX = 0, parentY = 0, isRoot = false) {
    if (!layer || layers.has(layer.id) || (!isRoot && layer.vis === false)) return false;
    if (!isRoot && isAnnotation(layer)) {
      droppedAnnotations++;
      return false;
    }
    const x = isRoot ? 0 : round(parentX + num(layer.x));
    const y = isRoot ? 0 : round(parentY + num(layer.y));
    const w = round(num(layer.w));
    const h = round(num(layer.h));
    if (!isRoot && (x + w < -1 || y + h < -1 || x > board.w + 1 || y > board.h + 1)) {
      droppedOutside.push({ id: layer.id, name: layer.name, abs: { x, y, w, h } });
      return false;
    }

    const kept = { ...layer, kids: [] };
    layers.set(layer.id, kept);
    for (const id of layer.kids || []) {
      if (visit(original.get(id), x, y)) kept.kids.push(id);
    }
    return true;
  }

  if (root) visit(root, 0, 0, true);
  return { layers, root: root && layers.get(root.id), droppedOutside, droppedAnnotations };
}
