'use strict';
/* 縦書きビューアー試作: 青空文庫txt / zip 対応
   本文表示はこのまま Android WebView に載せる想定。 */

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

/* 青空文庫のルビ記法をトークン化する。
   ｜漢字《かんじ》 と 漢字《かんじ》 の両方に対応。 */
function tokenize(s) {
  const tokens = [];
  const pushText = (t) => { if (t) tokens.push({ t: 'text', s: t }); };
  let i = 0;
  while (i < s.length) {
    if (s[i] === '｜') {
      const open = s.indexOf('《', i);
      const close = open >= 0 ? s.indexOf('》', open) : -1;
      if (open > i && close > open) {
        tokens.push({ t: 'ruby', base: s.slice(i + 1, open), rt: s.slice(open + 1, close) });
        i = close + 1;
        continue;
      }
      pushText('｜'); i += 1; continue;
    }
    if (s[i] === '《') {
      const close = s.indexOf('》', i);
      const last = tokens[tokens.length - 1];
      if (close > i && last && last.t === 'text') {
        const m = last.s.match(/[一-鿿々ヶヵ]+$/);
        if (m) {
          last.s = last.s.slice(0, last.s.length - m[0].length);
          if (!last.s) tokens.pop();
          tokens.push({ t: 'ruby', base: m[0], rt: s.slice(i + 1, close) });
          i = close + 1;
          continue;
        }
      }
      pushText('《'); i += 1; continue;
    }
    let j = i;
    while (j < s.length && s[j] !== '｜' && s[j] !== '《') j += 1;
    pushText(s.slice(i, j));
    i = j;
  }
  return tokens;
}

function tokenLen(tok) {
  return Array.from(tok.t === 'ruby' ? tok.base : tok.s).length;
}
function tokensLen(tokens) {
  return tokens.reduce((a, t) => a + tokenLen(t), 0);
}
function tokensToHtml(tokens) {
  return tokens.map((tok) => tok.t === 'ruby'
    ? '<ruby>' + escapeHtml(tok.base) + '<rt>' + escapeHtml(tok.rt) + '</rt></ruby>'
    : escapeHtml(tok.s)).join('');
}
function tokensPlain(tokens) {
  return tokens.map((tok) => (tok.t === 'ruby' ? tok.base : tok.s)).join('');
}

/* 青空文庫形式のtxtを、題名・著者・本文ブロックに分ける。 */
function parseAozora(rawText, fileName) {
  const text = rawText.replace(/\r\n?/g, '\n').replace(/^﻿/, '');
  let lines = text.split('\n');
  let title = '';
  let author = '';

  // ヘッダ（題名・著者・記号説明）を切り離す
  const sepIdx = [];
  for (let i = 0; i < Math.min(lines.length, 80); i += 1) {
    if (/^-{10,}$/.test(lines[i].trim())) sepIdx.push(i);
  }
  if (sepIdx.length >= 2) {
    const head = lines.slice(0, sepIdx[0]).map((l) => l.trim()).filter(Boolean);
    if (head[0]) title = head[0];
    if (head[1]) author = head[1];
    lines = lines.slice(sepIdx[1] + 1);
  } else if (sepIdx.length === 1) {
    const head = lines.slice(0, sepIdx[0]).map((l) => l.trim()).filter(Boolean);
    if (head[0]) title = head[0];
    if (head[1]) author = head[1];
    lines = lines.slice(sepIdx[0] + 1);
  }

  // 底本以降のフッタを切り離す
  const footIdx = lines.findIndex((l) => /^底本[：:]/.test(l.trim()));
  if (footIdx >= 0) lines = lines.slice(0, footIdx);

  if (!title) title = (fileName || '無題').replace(/\.(txt|text|zip)$/i, '');

  const blocks = [];
  let id = 0;
  const add = (type, tokens, extra) => {
    blocks.push(Object.assign({ id: id += 1, type, tokens, len: tokensLen(tokens) }, extra || {}));
  };

  if (title) add('title', tokenize(title));
  if (author) add('author', tokenize(author));
  if (title || author) add('break', []);

  let prevBlank = true;
  for (const rawLine of lines) {
    let line = rawLine.replace(/\s+$/, '');
    if (!line.trim()) {
      if (!prevBlank) add('blank', []);
      prevBlank = true;
      continue;
    }
    prevBlank = false;

    if (/［＃改ページ］/.test(line)) { add('break', []); continue; }

    const heading = line.match(/［＃「([^」]+)」は(?:大|中|小)見出し］/);
    if (heading) { add('h', tokenize(heading[1])); continue; }

    line = line
      .replace(/※［＃[^］]*］/g, '〓')   // 外字注記は〓で示す
      .replace(/［＃[^］]*］/g, '');       // その他の注記は落とす
    if (!line.trim()) continue;

    let noIndent = false;
    if (line.startsWith('　')) { noIndent = true; line = line.slice(1); }
    add('p', tokenize(line), { noIndent });
  }
  while (blocks.length && blocks[blocks.length - 1].type === 'blank') blocks.pop();
  return { title, author, blocks };
}

const SAMPLE_TEXT = [
  '縦書きの試作',
  'ゾラック',
  '-------------------------------------------------------',
  '【テキスト中に現れる記号について】',
  '《》はルビを表します。',
  '-------------------------------------------------------',
  '',
  '［＃「はじめに」は大見出し］',
  '　これは縦書きビューアーの試作です。左側をタップすると次のページ、右側をタップすると前のページへ進みます。真ん中をタップするとメニューが出たり消えたりします。',
  '　青空文庫の文章では、｜漢字《かんじ》のようにルビが付きます。漢字《かんじ》と書かれた形でも、同じように読み仮名が付きます。句読点や「かぎ括弧」、――ダッシュや……三点リーダも、縦書きの作法で表示されます。',
  '　文字の大きさや行間、背景の色は、右上の「Aa」から変えられます。生成りの背景に明朝体、というのが本らしい組み合わせです。夜に読むときは夜モードもどうぞ。',
  '',
  '［＃「ファイルを開く」は大見出し］',
  '　右上の「開く」から、青空文庫で配布されているtxtファイルを選んでください。Shift_JISの文字コードは自動で判定します。ダウンロードしたままのzipファイルも、そのまま開けます。',
  '　途中で閉じても、開き直せば続きのページからそのまま読めます。見出しのある作品では、目次から章へ飛ぶこともできます。',
  '［＃改ページ］',
  '［＃「おわりに」は大見出し］',
  '　この試作の本文表示は、そのままAndroidアプリの中身に使える形で作ってあります。読み心地がよければ、次はAPKにして端末に入れましょう。',
  '　タリホー！',
  '',
  '底本：「試作」ゾラック'
].join('\n');

/* ---- ファイル読み込み ---- */

function decodeTextBytes(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (e) {
    return new TextDecoder('shift-jis').decode(bytes);
  }
}

/* zipの中から一番大きいtxtを取り出す（青空文庫の配布形式）。 */
async function extractTxtFromZip(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let eocd = -1;
  for (let i = buffer.byteLength - 22; i >= 0; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zipとして読めませんでした');
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  let best = null;
  for (let n = 0; n < count; n += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compSize = view.getUint32(offset + 20, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = new TextDecoder('shift-jis').decode(bytes.slice(offset + 46, offset + 46 + nameLen));
    if (/\.txt$/i.test(name) && (!best || compSize > best.compSize)) {
      best = { name, method, compSize, localOffset };
    }
    offset += 46 + nameLen + extraLen + commentLen;
  }
  if (!best) throw new Error('zipの中にtxtが見つかりませんでした');
  const lo = best.localOffset;
  if (view.getUint32(lo, true) !== 0x04034b50) throw new Error('zipの中身が壊れています');
  const dataStart = lo + 30 + view.getUint16(lo + 26, true) + view.getUint16(lo + 28, true);
  const comp = bytes.slice(dataStart, dataStart + best.compSize);
  if (best.method === 0) return comp;
  if (best.method === 8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('このブラウザではzipを展開できません。txtに展開してから開いてください');
    }
    const stream = new Blob([comp]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  throw new Error('対応していないzip圧縮形式です');
}

/* ---- ページ分割 ---- */

function splitTokens(tokens, maxChars) {
  const head = [];
  const tail = [];
  let used = 0;
  let overflowing = false;
  for (const tok of tokens) {
    if (overflowing) { tail.push(tok); continue; }
    const len = tokenLen(tok);
    if (used + len <= maxChars) { head.push(tok); used += len; continue; }
    overflowing = true;
    if (tok.t === 'text' && used < maxChars) {
      const chars = Array.from(tok.s);
      const take = maxChars - used;
      head.push({ t: 'text', s: chars.slice(0, take).join('') });
      tail.push({ t: 'text', s: chars.slice(take).join('') });
      used = maxChars;
      continue;
    }
    tail.push(tok);
  }
  return { head, tail, headLen: used };
}

function sliceToHtml(slice) {
  const inner = tokensToHtml(slice.tokens);
  if (slice.type === 'title') return '<h2>' + inner + '</h2>';
  if (slice.type === 'author') return '<p class="author">' + inner + '</p>';
  if (slice.type === 'h') return '<h2>' + inner + '</h2>';
  if (slice.type === 'blank') return '<p class="blank">　</p>';
  const cls = (slice.cont || slice.noIndent) ? ' class="no-indent"' : '';
  return '<p' + cls + '>' + inner + '</p>';
}

const state = {
  book: null,
  bookKey: 'sample',
  pages: [],
  toc: [],
  pageIndex: 0,
  settings: { fontSize: 19, lineHeight: 1.9, theme: 'kinari', font: 'mincho' }
};

function pageCapacity(pageEl) {
  const cs = getComputedStyle(pageEl);
  const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const contentW = pageEl.clientWidth - padX;
  const contentH = pageEl.clientHeight - padY;
  const { fontSize, lineHeight } = state.settings;
  const charsPerLine = Math.max(5, Math.floor(contentH / (fontSize * 1.04)));
  const lines = Math.max(3, Math.floor(contentW / (fontSize * lineHeight)));
  // 溢れはpaginate側で実測して次ページへ送るので、ここでは目いっぱい入れる。
  // 減らすと右から詰める縦書きでは余りが左端に寄って余白が広く見える。
  return { charsPerLine, lines, capacity: charsPerLine * lines };
}

function paginate(pageEl) {
  const { charsPerLine, capacity } = pageCapacity(pageEl);
  const queue = state.book.blocks.map((b) => ({
    blockId: b.id, type: b.type, tokens: b.tokens, start: 0, cont: false, noIndent: b.noIndent
  }));
  const pages = [];

  while (queue.length) {
    const chunk = [];
    let count = 0;
    while (queue.length && count < capacity) {
      const item = queue[0];
      if (item.type === 'break') {
        queue.shift();
        if (chunk.length) break;
        continue;
      }
      if ((item.type === 'h' || item.type === 'title') && chunk.length) break;
      if (item.type === 'blank') {
        chunk.push(queue.shift());
        count += Math.ceil(charsPerLine * 0.6);
        continue;
      }
      const len = tokensLen(item.tokens);
      const waste = item.type === 'p'
        ? (charsPerLine - (len % charsPerLine)) % charsPerLine : charsPerLine;
      if (count + len + waste <= capacity || chunk.length === 0 && len <= capacity) {
        chunk.push(queue.shift());
        count += len + waste;
        continue;
      }
      const room = capacity - count;
      if (room < charsPerLine) break;
      const { head, tail, headLen } = splitTokens(item.tokens, room);
      if (!head.length) break;
      chunk.push(Object.assign({}, item, { tokens: head }));
      queue[0] = Object.assign({}, item, {
        tokens: tail, start: item.start + headLen, cont: true
      });
      count = capacity;
    }
    if (!chunk.length) { queue.shift(); continue; }

    // 実測して溢れていたら、末尾を次のページへ送る
    for (let guard = 0; guard < 14; guard += 1) {
      pageEl.innerHTML = chunk.map(sliceToHtml).join('');
      if (pageEl.scrollWidth <= pageEl.clientWidth + 2) break;
      const last = chunk[chunk.length - 1];
      const lastLen = tokensLen(last.tokens);
      if (lastLen <= 12 && chunk.length === 1) break;
      if (lastLen <= 12) {
        queue.unshift(chunk.pop());
        continue;
      }
      const keep = Math.max(10, Math.floor(lastLen * 0.8));
      const { head, tail, headLen } = splitTokens(last.tokens, keep);
      chunk[chunk.length - 1] = Object.assign({}, last, { tokens: head });
      queue.unshift(Object.assign({}, last, {
        tokens: tail, start: last.start + headLen, cont: true
      }));
    }
    pages.push(chunk);
  }
  state.pages = pages.length ? pages : [[]];
  state.toc = [];
  state.pages.forEach((chunk, idx) => {
    chunk.forEach((slice) => {
      if (slice.type === 'h') state.toc.push({ title: tokensPlain(slice.tokens), page: idx });
    });
  });
}

function currentAnchor() {
  const chunk = state.pages[state.pageIndex] || [];
  const first = chunk.find((s) => s.type === 'p' || s.type === 'h');
  return first ? { blockId: first.blockId, start: first.start } : null;
}
function pageForAnchor(anchor) {
  if (!anchor) return 0;
  for (let i = 0; i < state.pages.length; i += 1) {
    for (const slice of state.pages[i]) {
      if (slice.blockId === anchor.blockId &&
          anchor.start >= slice.start &&
          anchor.start < slice.start + Math.max(1, tokensLen(slice.tokens))) return i;
      if (slice.blockId > anchor.blockId) return Math.max(0, i - 1);
    }
  }
  return state.pages.length - 1;
}

/* ---- 最後に読んだ本の保存（閉じて開き直しても続きから） ---- */

function idbOpen() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no idb')); return; }
    const req = indexedDB.open('tategaki-viewer', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('books'); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbOp(mode, fn) {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', mode);
    const req = fn(tx.objectStore('books'));
    tx.oncomplete = () => { db.close(); resolve(req ? req.result : undefined); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
async function saveLastBook(record) {
  try {
    await idbOp('readwrite', (store) => store.put(record, 'last'));
  } catch (e) {
    try { localStorage.setItem('tategaki-last-book', JSON.stringify(record)); } catch (e2) {}
  }
}
async function loadLastBook() {
  try {
    const record = await idbOp('readonly', (store) => store.get('last'));
    if (record && record.text) return record;
  } catch (e) { /* localStorageへ */ }
  try {
    const record = JSON.parse(localStorage.getItem('tategaki-last-book') || 'null');
    if (record && record.text) return record;
  } catch (e) {}
  return null;
}
async function clearLastBook() {
  try { await idbOp('readwrite', (store) => store.delete('last')); } catch (e) {}
  try { localStorage.removeItem('tategaki-last-book'); } catch (e) {}
}

/* ---- 画面 ---- */

function init() {
  const $ = (id) => document.getElementById(id);
  const pageEl = $('page');

  /* 左上の時計（ステータスバーを消す代わり） */
  const updateClock = () => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    $('clock').textContent = hh + ':' + mm;
  };
  updateClock();
  setInterval(updateClock, 5000);
  let toastTimer = null;
  let barsTimer = null;
  const scheduleHideBars = () => {
    clearTimeout(barsTimer);
    barsTimer = setTimeout(() => {
      if ($('settings').hidden && $('toc').hidden) {
        document.body.classList.add('bars-hidden');
      }
    }, 3500);
  };

  const toast = (msg) => {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  };

  try {
    const saved = JSON.parse(localStorage.getItem('tategaki-settings') || 'null');
    if (saved) Object.assign(state.settings, saved);
  } catch (e) { /* 保存が読めなくても続行 */ }

  function applySettings() {
    const s = state.settings;
    document.body.dataset.theme = s.theme;
    document.body.dataset.font = s.font;
    pageEl.style.fontSize = s.fontSize + 'px';
    pageEl.style.lineHeight = String(s.lineHeight);
    $('font-value').textContent = s.fontSize + 'px';
    $('lh-value').textContent = s.lineHeight.toFixed(1);
    document.querySelectorAll('#theme-seg button').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.theme === s.theme)));
    document.querySelectorAll('#font-seg button').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.font === s.font)));
    try { localStorage.setItem('tategaki-settings', JSON.stringify(s)); } catch (e) {}
  }

  function render() {
    const chunk = state.pages[state.pageIndex] || [];
    pageEl.innerHTML = chunk.map(sliceToHtml).join('');
    $('book-title').textContent = state.book
      ? state.book.title + (state.book.author ? '　' + state.book.author : '') : '縦書きビューアー';
    $('page-info').textContent = (state.pageIndex + 1) + ' / ' + state.pages.length;
    $('progress-fill').style.width =
      (state.pages.length > 1 ? (state.pageIndex / (state.pages.length - 1)) * 100 : 100) + '%';
    $('btn-toc').hidden = state.toc.length === 0;
    const anchor = currentAnchor();
    if (anchor) {
      try {
        localStorage.setItem('tategaki-bookmark:' + state.bookKey, JSON.stringify(anchor));
      } catch (e) {}
    }
  }

  function repaginate(keepAnchor) {
    const anchor = keepAnchor ? currentAnchor() : null;
    paginate(pageEl);
    state.pageIndex = anchor ? pageForAnchor(anchor) : 0;
    render();
  }

  function loadBook(book, key, restore) {
    state.book = book;
    state.bookKey = key;
    state.pageIndex = 0;
    paginate(pageEl);
    if (restore) {
      try {
        const anchor = JSON.parse(localStorage.getItem('tategaki-bookmark:' + key) || 'null');
        if (anchor) state.pageIndex = pageForAnchor(anchor);
      } catch (e) {}
    }
    render();
  }

  const goNext = () => {
    if (state.pageIndex < state.pages.length - 1) { state.pageIndex += 1; render(); }
    else toast('最後のページです');
  };
  const goPrev = () => {
    if (state.pageIndex > 0) { state.pageIndex -= 1; render(); }
    else toast('最初のページです');
  };

  $('tap-next').addEventListener('click', goNext);
  $('tap-prev').addEventListener('click', goPrev);
  $('tap-center').addEventListener('click', () => {
    clearTimeout(barsTimer);
    document.body.classList.toggle('bars-hidden');
    $('settings').hidden = true;
    $('toc').hidden = true;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); goNext(); }
    if (e.key === 'ArrowRight' || e.key === 'PageUp') { e.preventDefault(); goPrev(); }
    if (e.key === 'm' || e.key === 'M' || e.key === 'Escape') {
      clearTimeout(barsTimer);
      document.body.classList.toggle('bars-hidden');
    }
  });

  let touchX = null;
  document.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    touchX = null;
    if (dx > 56) goNext();       // 右開き: 右へ払うと次へ
    else if (dx < -56) goPrev();
  }, { passive: true });

  $('btn-settings').addEventListener('click', () => {
    $('toc').hidden = true;
    $('settings').hidden = !$('settings').hidden;
  });
  $('btn-settings-close').addEventListener('click', () => { $('settings').hidden = true; });
  $('font-minus').addEventListener('click', () => {
    state.settings.fontSize = Math.max(14, state.settings.fontSize - 1);
    applySettings(); repaginate(true);
  });
  $('font-plus').addEventListener('click', () => {
    state.settings.fontSize = Math.min(30, state.settings.fontSize + 1);
    applySettings(); repaginate(true);
  });
  $('lh-minus').addEventListener('click', () => {
    state.settings.lineHeight = Math.max(1.5, +(state.settings.lineHeight - 0.1).toFixed(1));
    applySettings(); repaginate(true);
  });
  $('lh-plus').addEventListener('click', () => {
    state.settings.lineHeight = Math.min(2.6, +(state.settings.lineHeight + 0.1).toFixed(1));
    applySettings(); repaginate(true);
  });
  $('theme-seg').addEventListener('click', (e) => {
    if (!e.target.dataset.theme) return;
    state.settings.theme = e.target.dataset.theme;
    applySettings();
  });
  $('font-seg').addEventListener('click', (e) => {
    if (!e.target.dataset.font) return;
    state.settings.font = e.target.dataset.font;
    applySettings(); repaginate(true);
  });

  $('btn-toc').addEventListener('click', () => {
    $('settings').hidden = true;
    const list = $('toc-list');
    list.innerHTML = '';
    state.toc.forEach((entry) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = entry.title;
      b.addEventListener('click', () => {
        state.pageIndex = entry.page;
        $('toc').hidden = true;
        render();
      });
      list.appendChild(b);
    });
    $('toc').hidden = !$('toc').hidden;
  });
  $('btn-toc-close').addEventListener('click', () => { $('toc').hidden = true; });

  let userOpened = false;
  async function openFileData(name, size, buffer) {
    try {
      toast('読み込んでいます…');
      const bytes = /\.zip$/i.test(name)
        ? await extractTxtFromZip(buffer)
        : new Uint8Array(buffer);
      const text = decodeTextBytes(bytes);
      const book = parseAozora(text, name);
      if (!book.blocks.some((b) => b.type === 'p')) throw new Error('本文が見つかりませんでした');
      userOpened = true;
      loadBook(book, name + ':' + size, true);
      saveLastBook({ name, size, text });
      document.body.classList.remove('bars-hidden');
      toast('「' + book.title + '」を開きました。画面の真ん中タップでメニュー');
      scheduleHideBars();
    } catch (err) {
      toast(err && err.message ? err.message : 'ファイルを開けませんでした');
    }
  }
  async function openFile(file) {
    openFileData(file.name, file.size, await file.arrayBuffer());
  }

  /* Androidアプリ側から渡されたファイル（他アプリで開く／共有）を受け取る */
  window.__tategakiOpenPending = () => {
    try {
      if (!window.AndroidBridge) return;
      const json = window.AndroidBridge.consumePendingFile();
      if (!json) return;
      const record = JSON.parse(json);
      const binary = atob(record.base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      userOpened = true;
      openFileData(record.name, record.size, bytes.buffer);
    } catch (e) {
      toast('ファイルを開けませんでした');
    }
  };
  /* Androidの戻るボタン: 設定・目次・メニューを閉じる。閉じるものがなければ false */
  window.__tategakiBack = () => {
    if (!$('settings').hidden || !$('toc').hidden) {
      $('settings').hidden = true;
      $('toc').hidden = true;
      return true;
    }
    if (!document.body.classList.contains('bars-hidden')) {
      document.body.classList.add('bars-hidden');
      return true;
    }
    return false;
  };

  /* WEB版: ファイル関連付けで開かれたtxt/zipを受け取る */
  if ('launchQueue' in window && window.launchQueue.setConsumer) {
    window.launchQueue.setConsumer(async (params) => {
      if (!params.files || !params.files.length) return;
      const file = await params.files[0].getFile();
      userOpened = true;
      openFile(file);
    });
  }

  $('btn-open').addEventListener('click', () => $('file-input').click());
  $('file-input').addEventListener('change', (e) => {
    if (e.target.files[0]) openFile(e.target.files[0]);
    e.target.value = '';
  });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer.files[0]) openFile(e.dataTransfer.files[0]);
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => repaginate(true), 180);
  });

  $('btn-restart').addEventListener('click', () => {
    state.pageIndex = 0;
    $('settings').hidden = true;
    render();
  });
  $('btn-sample').addEventListener('click', () => {
    userOpened = true;
    clearLastBook();
    $('settings').hidden = true;
    loadBook(parseAozora(SAMPLE_TEXT, 'sample.txt'), 'sample', false);
  });

  applySettings();
  loadBook(parseAozora(SAMPLE_TEXT, 'sample.txt'), 'sample', false);
  window.__tategakiOpenPending();
  loadLastBook().then((record) => {
    if (!record || userOpened) return;
    const book = parseAozora(record.text, record.name);
    if (!book.blocks.some((b) => b.type === 'p')) return;
    loadBook(book, record.name + ':' + record.size, true);
    toast('「' + book.title + '」の続きから開きました。真ん中タップでメニュー');
    scheduleHideBars();
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  /* WEB版のみオフライン保存を有効化（Androidアプリ内では使わない） */
  if (!window.AndroidBridge && 'serviceWorker' in navigator &&
      (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { tokenize, tokensPlain, parseAozora, decodeTextBytes, splitTokens, extractTxtFromZip, SAMPLE_TEXT };
}
