(() => {
  const PID = __PID__;
  const FILE_ID = __FILE_ID__;
  const LAYER_ID = __LAYER_ID__;
  const PROBE = __PROBE__;
  const mi = window.sourceManager && window.sourceManager.masterInstance;
  if (!mi?.bridge) {
    const route = window.location?.pathname || '';
    const text = (window.document?.body?.innerText || '').slice(0, 1800);
    if (/无权查看|暂无访问权限|无访问权限|申请访问权限|access denied|permission denied|you (?:do not|don't) have (?:access|permission)/i.test(text)) {
      return { ok: false, err: 'ACCESS_DENIED' };
    }
    if (/^\/(?:login|signin|sign-in)(?:\/|$)/i.test(route) || /请(?:先)?登录(?:后|查看)|登录后(?:可|查看)|sign in to (?:continue|view)/i.test(text)) {
      return { ok: false, err: 'LOGIN_REQUIRED' };
    }
    return { ok: false, err: 'EDITOR_NOT_READY' };
  }
  const br = mi.bridge;
  const pages = br.getPageListVal() || [];
  if (!pages.length) return { ok: false, err: 'EDITOR_NOT_READY' };
  if (!PID) {
    return { ok: true, pages: pages.filter(p => !p.isVirtual).map(p => ({ id: p.id, name: p.name })) };
  }
  const page = pages.find(p => p.id === PID);
  if (!page) return { ok: false, err: 'PAGE_NOT_FOUND' };
  let pd;
  try { pd = br.getPageLayerDetail(PID); } catch {
    return { ok: false, err: 'PAGE_NOT_READY', pageId: PID };
  }
  const layers = pd?.id === PID ? pd.layers || [] : [];
  if (pd?.id !== PID || (!layers.length && !page.dataLoaded)) return { ok: false, err: 'PAGE_NOT_READY', pageId: PID };
  if (LAYER_ID && !layers.length) return { ok: false, err: 'LAYER_NOT_ARTBOARD', pageId: PID };
  if (PROBE && !layers.length) return { ok: true, pageId: PID, artboards: [] };
  if (!layers.length) {
    const loaded = !!page.dataLoaded;
    const dump0 = { fileId: FILE_ID, page: { id: PID, name: page.name || '', bg: pd?.backgroundColor || null }, artboards: [], textStyles: {}, stats: { artboards: 0, layers: 0, pageLayerTotal: 0 } };
    window.__mgDump = JSON.stringify(dump0);
    return { ok: true, empty: true, dataLoaded: loaded, boards: 0, layers: 0, pageLayerTotal: 0, len: window.__mgDump.length };
  }
  const byId = new Map(); for (const l of layers) byId.set(l.id, l);
  const childrenOf = new Map();
  for (const l of layers) { const p = l.parent || ''; let a = childrenOf.get(p); if (!a) { a = []; childrenOf.set(p, a); } a.push(l.id); }
  const trimPaint = (p) => ({ t: p.type, vis: p.isVisible, blend: p.blendMode, a: p.alpha,
    color: p.color ? { r: +p.color.red.toFixed(5), g: +p.color.green.toFixed(5), b: +p.color.blue.toFixed(5), a: +p.color.alpha.toFixed(4) } : null,
    csid: p.colorStyleId || '',
    img: p.image && p.image.imageRef ? { ref: p.image.imageRef, scaleMode: p.image.scaleMode, transform: p.image.transform || null } : null,
    grad: p.gradient && p.gradient.gradientStops && p.gradient.gradientStops.length ? { stops: p.gradient.gradientStops, handles: p.gradient.gradientHandlePositions, transform: p.gradient.transform } : null });
  const trimPaints = (arr) => Array.isArray(arr) ? arr.map(trimPaint) : null;
  const trimEffects = (arr) => Array.isArray(arr) ? arr.map(e => ({ t: e.type, vis: e.isEffectShow !== false, x: e.x, y: e.y, radius: e.radius, spread: e.spread, blend: e.blendMode,
    color: e.color ? { r: +e.color.red.toFixed(5), g: +e.color.green.toFixed(5), b: +e.color.blue.toFixed(5), a: +e.color.alpha.toFixed(4) } : null })) : null;

  const isArtboard = (l) => l.isFrame && !l.isSection && l.type === 9 && l.width > 20 && l.height > 20 && !l.isNote &&
    (!l.parent || !byId.has(l.parent) || (byId.get(l.parent) && byId.get(l.parent).isSection));
  const boards = layers.filter(l => isArtboard(l) && (!LAYER_ID || l.id === LAYER_ID));
  if (LAYER_ID && !boards.length) {
    return { ok: false, err: page.dataLoaded === false ? 'PAGE_NOT_READY' : 'LAYER_NOT_ARTBOARD', pageId: PID };
  }
  boards.sort((a, b) => (a.y - b.y) || (a.x - b.x));
  const summaries = boards.map(b => ({ id: b.id, name: b.name, width: b.width, height: b.height }));
  if (PROBE) return { ok: true, pageId: PID, pageName: page.name, artboards: summaries };

  const outBoards = [];
  let totalLayers = 0;
  for (const b of boards) {
    const recs = [];
    const stack = [b.id];
    const seen = new Set();
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      const l = byId.get(id);
      if (!l) continue;
      let d = null;
      try { d = br.getLayerData(id); } catch (e) {}
      const rec = { id: l.id, p: l.parent, name: l.name, t: l.type,
        x: l.x, y: l.y, w: l.width, h: l.height, rot: l.rotation, op: l.opacity,
        vis: l.isVisible !== false && !l.isHidden, clip: l.clip,
        rad: Array.isArray(l.cornerRadius) && l.cornerRadius.some(v => v) ? l.cornerRadius : null,
        isp: l.itemSpacing, pad: l.padding,
        fm: l.flexMode, ma: l.mainAxisAlignItems, ca: l.crossAxisAlignItems, fw: l.flexWrap, cs: l.crossSpacing,
        gt: l.groupType, frame: l.isFrame, section: l.isSection, comp: l.isComponent, inst: l.isInstance,
        sx: l.scaleX, sy: l.scaleY,
        fsid: l.fillStyleId || '', stid: l.strokeStyleId || '', esid: l.effectStyleId || '',
        sw: l.strokeWeight, sa: l.strokeAlign, sd: l.strokeDashes, sc: l.strokeCap, sj: l.strokeJoin,
        ix: l.index };
      if (d) { rec.fills = trimPaints(d.fills); rec.strokes = trimPaints(d.strokes); rec.eff = trimEffects(d.effects); }
      let kids = (d && Array.isArray(d.children)) ? d.children : null;
      if (!kids || !kids.length) kids = childrenOf.get(id) || [];
      rec.kids = kids;
      if (l.type === 25) {
        try {
          const pr = br.getLayerProperties(id, ['content','paints','textStyleId','textAlignHorizontal','textAlignVertical','textAutoResize','textMaxLine']);
          const dd = pr && pr.data;
          if (dd) {
            if (dd.content != null) rec.txt = dd.content;
            if (Array.isArray(dd.paints)) rec.tp = dd.paints.map(x => ({ s: x.start, e: x.end, sid: x.styleId || '', c: trimPaints(x.textLayerColor) }));
            rec.tsid = dd.textStyleId || '';
            rec.taH = dd.textAlignHorizontal; rec.taV = dd.textAlignVertical;
            rec.tAR = dd.textAutoResize; rec.tML = dd.textMaxLine;
          }
        } catch (e) {}
      }
      if (l.type === 33) {
        try { const fp = br.getFillPath(id); if (fp && fp.data) rec.pf = fp.data; } catch (e) {}
        try { const sp = br.getStrokePath(id); if (sp && sp.data) rec.ps = sp.data; } catch (e) {}
      }
      recs.push(rec);
      totalLayers++;
      for (const k of kids) if (byId.has(k) && !seen.has(k)) stack.push(k);
    }
    outBoards.push({ id: b.id, name: b.name, x: b.x, y: b.y, w: b.width, h: b.height, layers: recs });
  }
  const textStyles = {};
  for (const t of (pd.texts || [])) textStyles[t.id] = { id: t.id, postscriptName: t.postscriptName, fontFamily: t.fontFamily, fontStyle: t.fontStyle, fontWeight: t.fontWeight, fontSize: t.fontSize, letterSpacing: t.letterSpacing, letterSpacingUnit: t.letterSpacingUnit, height: t.height, fontHeightPercent: t.fontHeightPercent, textCase: t.textCase, decoration: t.decoration, fontDefaultLineHeight: t.fontDefaultLineHeight };
  const dump = {
    fileId: FILE_ID, page: { id: pd.id, name: page.name || '', bg: pd.backgroundColor || null },
    artboards: outBoards, textStyles,
    stats: { artboards: outBoards.length, layers: totalLayers, pageLayerTotal: layers.length }
  };
  window.__mgDump = JSON.stringify(dump);
  return { ok: true, boards: outBoards.length, layers: totalLayers, pageLayerTotal: layers.length, len: window.__mgDump.length };
})()
