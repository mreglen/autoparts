// ===== helpers.js — загружается в storage одним вызовом =====
// Палитра редизайна
storage.C = {
  brand:'#2563EB', brandSoft:'#EFF6FF', iconBubble:'#EAF3FF', accent:'#F97316', accentSoft:'#FFF7ED',
  surface:'#FFFFFF', bg:'#F4F7FA', subtle:'#F1F5F9',
  ink:'#0F172A', inkSoft:'#334155', inkMuted:'#64748B', inkFaint:'#94A3B8',
  line:'#DCE4EC', lineSoft:'#EEF2F7',
  success:'#059669', successSoft:'#ECFDF5', warning:'#D97706', warningSoft:'#FFFBEB',
  danger:'#DC2626', dangerSoft:'#FEF2F2',
  heroFrom:'#0B4FB3', heroTo:'#3B93F7'
};

// Шрифт: Golos Text → Inter → Manrope → system
storage.pickFont = function() {
  for (const n of ['Golos Text','Inter','Manrope','Work Sans']) {
    try { const f = penpot.fonts.findByName(n); if (f) return { id: f.fontId, family: f.fontFamily }; } catch(e) {}
  }
  return null;
};

// Lucide SVG (24x24, stroke) — имя из 'icon / xxx'
storage.ICON_PATHS = {
  plus:'<path d="M5 12h14"/><path d="M12 5v14"/>',
  home:'<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="m9 22V12h6v10"/>',
  calendar:'<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
  clipboard:'<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M9 12h6"/><path d="M9 16h6"/>',
  planner:'<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/><path d="M16 18h.01"/>',
  chat:'<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  more:'<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  chevronLeft:'<path d="m15 18-6-6 6-6"/>',
  chevronRight:'<path d="m9 18 6-6-6-6"/>',
  send:'<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  file:'<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  alert:'<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
  filter:'<path d="M10 20a1 1 0 0 0 .553.895l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .517-1.341L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.742 1.67l7.225 7.989A2 2 0 0 1 10 14z"/>',
  search:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  bell:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  box:'<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><path d="m3.3 7 7.703 4.734a2 2 0 0 0 1.994 0L20.7 7"/><path d="m7.5 4.27 9 5.15"/>',
  clock:'<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  user:'<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  wrench:'<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  chart:'<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M7 16v-5"/><path d="M12 16V8"/><path d="M17 16v-8"/>',
  x:'<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'
};

storage.svgFor = function(iconName, color) {
  const key = (iconName||'').replace(/^icon\s*\/\s*/,'').trim();
  const body = storage.ICON_PATHS[key] || storage.ICON_PATHS.box;
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="' + color +
    '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + body + '</svg>';
};

// font "26/800" -> {size, weight}
storage.parseFont = function(f) {
  if (!f) return { size: 14, weight: '400' };
  const m = String(f).split('/');
  return { size: parseFloat(m[0]) || 14, weight: m[1] || '400' };
};

// цвет экрана может быть старым #1366d6/#4f46e5 — мапим на brand
storage.mapColor = function(c) {
  if (!c) return null;
  const u = c.toUpperCase();
  const map = { '#1366D6':'#2563EB', '#4F46E5':'#2563EB', '#172033':'#0F172A', '#667085':'#64748B', '#F5F7FB':'#F4F7FA', '#EEF2FF':'#EFF6FF' };
  return map[u] || u;
};

// Рендер одной ноды JSON-экрана. parent — контейнер (board), ox/oy — абсолютные координаты origin родителя на странице.
storage.renderNode = function(node, parent, ox, oy, s, font) {
  const X = ox + (node.x||0)*s, Y = oy + (node.y||0)*s;
  const W = Math.max(0.5,(node.w||1)*s), H = Math.max(0.5,(node.h||1)*s);
  let sh = null;
  if (node.t === 'board' || node.t === 'rectangle') {
    sh = node.t === 'board' ? penpot.createBoard() : penpot.createRectangle();
    sh.name = node.n || node.t;
    sh.x = X; sh.y = Y; sh.resize(W, H);
    if (node.r) sh.borderRadius = node.r * s;
    if (node.g === 'hero') {
      sh.fills = [{ fillColorGradient: { type:'linear', startX:0, startY:0, endX:0, endY:100, width:100, stops:[{color:'#0B4FB3',offset:0},{color:'#3B93F7',offset:1}] } }];
    } else {
      const f = storage.mapColor(node.f);
      sh.fills = f ? [{ fillColor: f }] : [];
    }
    if (node.s) sh.strokes = [{ strokeColor: storage.mapColor(node.s), strokeWidth: Math.max(1, s*0.9), strokeAlignment: 'inner' }];
    parent.appendChild(sh);
    for (const c of (node.c||[])) storage.renderNode(c, sh, X, Y, s, font);
  } else if (node.t === 'ellipse') {
    sh = penpot.createEllipse();
    sh.name = node.n || 'ellipse';
    sh.x = X; sh.y = Y; sh.resize(W, H);
    const f = storage.mapColor(node.f);
    sh.fills = f ? [{ fillColor: f }] : [];
    if (node.s) sh.strokes = [{ strokeColor: storage.mapColor(node.s), strokeWidth: Math.max(1, s*0.9), strokeAlignment: 'inner' }];
    parent.appendChild(sh);
  } else if (node.t === 'text') {
    sh = penpot.createText(node.text || '');
    sh.name = node.n || 'text';
    sh.x = X; sh.y = Y;
    const pf = storage.parseFont(node.font);
    if (font) { try { sh.fontId = font.id; sh.fontFamily = font.family; } catch(e) {} }
    sh.fontSize = pf.size * s;
    try { sh.fontWeight = pf.weight; } catch(e) {}
    const f = storage.mapColor(node.f);
    sh.fills = [{ fillColor: f || '#0F172A' }];
    sh.resize(W, H);
    sh.growType = 'fixed';
    parent.appendChild(sh);
  } else if (node.t === 'group') {
    // иконка: lucide через SVG. Цвет — brand если рядом bubble #EAF3FF, иначе ink.
    let color = '#0F172A';
    if (parent && parent.children) {
      for (const sib of parent.children) {
        if (sib.type === 'ellipse' && sib.fills && sib.fills[0] && String(sib.fills[0].fillColor).toUpperCase() === '#EAF3FF') { color = '#2563EB'; break; }
      }
    }
    const g = penpot.createShapeFromSvg(storage.svgFor(node.n, color));
    if (g) {
      g.name = node.n || 'icon';
      g.x = X; g.y = Y;
      try { g.resize(W, H); } catch(e) {}
      parent.appendChild(g);
      sh = g;
    }
  }
  return sh;
};

// Верхнеуровнево: создаёт board-экран 390x844*s и наполняет его нодами
storage.renderScreen = function(screenJson, destX, destY, s, font) {
  const node = typeof screenJson === 'string' ? JSON.parse(screenJson) : screenJson;
  const b = penpot.createBoard();
  b.name = 'screen · ' + (node.n || 'untitled');
  b.x = destX; b.y = destY;
  b.resize(node.w*s, node.h*s);
  const f = storage.mapColor(node.f) || '#F4F7FA';
  b.fills = [{ fillColor: f }];
  b.clipContent = true;
  for (const c of (node.c||[])) storage.renderNode(c, b, destX, destY, s, font);
  return b;
};
