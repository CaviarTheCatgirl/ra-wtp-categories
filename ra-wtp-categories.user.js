// ==UserScript==
// @name         RA Want to Play – Custom Categories
// @namespace    ra-wtp-categories
// @version      1.20.0
// @author       CaviarTheCatgirl
// @description  Sort your RetroAchievements "Want to Play Games" list into your own drag-and-drop categories, or automatically by genre or hub, in several switchable views (saved per device/browser).
// @homepageURL  https://github.com/CaviarTheCatgirl/ra-wtp-categories
// @supportURL   https://github.com/CaviarTheCatgirl/ra-wtp-categories/issues
// @updateURL    https://raw.githubusercontent.com/CaviarTheCatgirl/ra-wtp-categories/main/ra-wtp-categories.user.js
// @downloadURL  https://raw.githubusercontent.com/CaviarTheCatgirl/ra-wtp-categories/main/ra-wtp-categories.user.js
// @match        https://retroachievements.org/*
// @require      https://cdn.jsdelivr.net/npm/sortablejs@1.15.6/Sortable.min.js
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_setClipboard
// @grant        GM_info
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @noframes
// @connect      retroachievements.org
// @connect      self
// @run-at       document-start
// @sandbox      JavaScript
// @inject-into  page
// ==/UserScript==

/* global Sortable */
(function () {
  'use strict';
  // Never run inside the hidden frame used to load list pages (see NET.frame)
  try {
    if (window.top !== window.self) return;
  } catch {
    return;
  }

  const PATH = '/game-list/play';
  const KEY = 'ragc_state_v1';
  const UNCAT = '__uncat';
  const REPO_URL = 'https://github.com/CaviarTheCatgirl/ra-wtp-categories';
  const scriptVersion = () => {
    try {
      return GM_info.script.version;
    } catch {
      return '?';
    }
  };
  const LONG_PRESS_MS = 250;

  if (typeof Sortable === 'undefined') {
    console.error('[RA Categories] SortableJS failed to load.');
    return;
  }

  // ───────────────────────── State ─────────────────────────
  function newId() {
    return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  const AUTO_KINDS = ['genre', 'misc', 'hub'];
  const KIND_PILL = { genre: 'Genre', misc: 'Misc.', hub: 'Hub' };
  function normalizeCats(list, viewKind) {
    const seen = new Set();
    const cats = (Array.isArray(list) ? list : [])
      .filter(c => c && typeof c === 'object')
      .map(c => ({
        id: String(c.id || newId()),
        name: String(c.name || 'Unnamed'),
        collapsed: !!c.collapsed,
        // Turned off: the chip turns see-through and the category is left out of the list
        hidden: !!c.hidden,
        // Shown as a shortcut in the toolbar
        pinned: !!c.pinned,
        games: (Array.isArray(c.games) ? c.games : [])
          .map(String)
          .filter(id => !seen.has(id) && seen.add(id)),
        // "Shadow copies": games whose main category is elsewhere, also shown here (faded)
        shadows: [...new Set((Array.isArray(c.shadows) ? c.shadows : []).map(String))],
        // Made by Auto-sort from genres or hubs (colour-coded); older categories in a
        // "Genres"/"Hubs" view get their view's kind
        src: AUTO_KINDS.includes(c.src)
          ? c.src
          : AUTO_KINDS.includes(viewKind) && c.id !== UNCAT
            ? viewKind
            : undefined,
      }));
    if (!cats.some(c => c.id === UNCAT)) {
      cats.push({ id: UNCAT, name: 'Uncategorized', collapsed: false, hidden: false, games: [], shadows: [] });
    }
    return cats;
  }

  // Several independent "views" (your own categories, by genre, by hub …), each with its own
  // categories. state.categories is always the active view's list; save() writes it back.
  function normalize(s) {
    if (!s || typeof s !== 'object') s = {};
    let views = Array.isArray(s.views) ? s.views.filter(v => v && typeof v === 'object') : [];
    if (!views.length) views = [{ id: 'v_main', name: 'My categories', categories: s.categories }];
    s.views = views.map(v => ({
      id: String(v.id || newId()),
      name: String(v.name || 'View'),
      kind: [...AUTO_KINDS, 'mixed'].includes(v.kind) ? v.kind : 'custom',
      categories: normalizeCats(v.categories, v.kind),
    }));
    if (!s.views.some(v => v.id === s.activeView)) s.activeView = s.views[0].id;
    s.categories = s.views.find(v => v.id === s.activeView).categories;
    s.customMode = s.customMode !== false;
    s.viewMode = s.viewMode === 'pages' ? 'pages' : 'infinite';
    s.pageSize = [25, 50, 100, 200].includes(s.pageSize) ? s.pageSize : 50;
    s.showDock = s.showDock !== false;
    s.genreMulti = s.genreMulti === 'primary' ? 'primary' : 'shadow';
    s.genreSource = s.genreSource === 'field' ? 'field' : 'hubs';
    // Auto-sort: what to sort by (any of genre / misc / hub), and which holds the real entry
    if (!Array.isArray(s.autoKinds)) {
      s.autoKinds = [];
      if (s.autoGenre !== false && s.autoKind !== 'hub') s.autoKinds.push('genre');
      if (s.autoHub === true || s.autoKind === 'hub') s.autoKinds.push('hub');
    }
    s.autoKinds = AUTO_KINDS.filter(k => s.autoKinds.includes(k));
    if (!s.autoKinds.length) s.autoKinds = ['genre'];
    delete s.autoKind;
    delete s.autoGenre;
    delete s.autoHub;
    s.autoMain = s.autoKinds.includes(s.autoMain) ? s.autoMain : s.autoKinds[0];
    s.colorCode = s.colorCode !== false;
    s.hubTypes = Array.isArray(s.hubTypes) ? s.hubTypes.map(String) : [];
    s.hubMin = [1, 2, 3, 5, 10].includes(s.hubMin) ? s.hubMin : 2;
    // How copies look: 'faded' (+ "copy" tag), 'tag' (only the tag), 'plain' (exactly like a normal row)
    s.copyStyle = ['faded', 'tag', 'plain'].includes(s.copyStyle) ? s.copyStyle : 'faded';
    // How the category manager shows things: sorting, grouping, folded groups
    const m = s.mgr && typeof s.mgr === 'object' ? s.mgr : {};
    s.mgr = {
      sort: ['manual', 'name', 'size'].includes(m.sort) ? m.sort : 'manual',
      group: m.group !== false,
      closed: Array.isArray(m.closed) ? m.closed.map(String) : [],
    };
    return s;
  }

  let state = normalize(GM_getValue(KEY, null));
  // A copy is pointless in the category that already holds the game itself
  function cleanShadows() {
    for (const c of state.categories) {
      const own = new Set(c.games);
      c.shadows = [...new Set(c.shadows || [])].filter(id => !own.has(id));
    }
  }
  function applyCopyStyle() {
    const h = document.documentElement;
    if (!h) return;
    h.classList.toggle('ragc-copy-tag', state.copyStyle === 'tag');
    h.classList.toggle('ragc-copy-plain', state.copyStyle === 'plain');
    h.classList.toggle('ragc-nocolor', !state.colorCode);
  }
  // Games a category shows, copies included
  function catCount(cat) {
    const n = cat.games.filter(id => presentIds.has(id)).length;
    return n + cat.shadows.filter(id => presentIds.has(id) && !cat.games.includes(id)).length;
  }
  const activeVw = () => state.views.find(v => v.id === state.activeView);
  // What gets stored/exported: every view, the active one with its current categories
  function serialize() {
    const v = activeVw();
    if (v) v.categories = state.categories;
    const { categories, ...rest } = state; // eslint-disable-line no-unused-vars
    return rest;
  }
  // "Undo" is only offered until the next change, so it can never throw away something newer
  let undoToast = null;
  function dropUndo() {
    undoToast?.remove();
    undoToast = null;
  }
  const save = () => {
    dropUndo();
    cleanShadows();
    GM_setValue(KEY, serialize());
  };
  const getCat = id => state.categories.find(c => c.id === id);
  const catOfGame = gid => state.categories.find(c => c.games.includes(gid));

  // ───────────────────────── DOM helpers ─────────────────────────
  const onPage = () => location.pathname.replace(/\/+$/, '') === PATH;
  const getTable = () =>
    document.querySelector('main table.table-highlight') || document.querySelector('main table');
  const getSiteBody = t => (t ? [...t.tBodies].find(b => !b.classList.contains('ragc-cat')) : null);
  const gameIdOf = tr => {
    const a = tr.querySelector('a[href*="/game/"]');
    const m = a && a.getAttribute('href').match(/\/game\/(\d+)/);
    return m ? m[1] : null;
  };
  const findSiteRow = id => {
    const body = getSiteBody(getTable());
    return body ? [...body.rows].find(r => gameIdOf(r) === id) : null;
  };

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls.trim();
    if (text != null) e.textContent = text;
    return e;
  }

  function svg(markup) {
    const t = document.createElement('template');
    t.innerHTML = markup.trim();
    return t.content.firstChild;
  }

  const ICON_PENCIL =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>';
  const ICON_X =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>';
  const ICON_DOWNLOAD =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 19h16"/></svg>';
  const ICON_UPLOAD =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M4 19h16"/></svg>';
  const ICON_GEAR =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
  const ICON_PLUS =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v8M8 12h8"/></svg>';

  const ICON_EYE =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const ICON_EYE_OFF =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.6 3.6M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7c1.9 0 3.6-.6 5-1.5M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/></svg>';
  const ICON_PIN =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5M8 3h8l-1 7 3 4v2H6v-2l3-4z"/></svg>';
  const ICON_LIST =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>';
  const ICON_GITHUB =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.69 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5z"/></svg>';

  const ICON_TAG =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><circle cx="7" cy="7" r="1.5"/></svg>';

  // ───────────────────────── Borrow the site's own look ─────────────────────────
  const site = { btn: '', badge: '', input: '', plusSvg: null, gap: '', panelBg: '', box: null };

  function findFilterButton() {
    const btns = [...document.querySelectorAll('main button')];
    return (
      btns.find(b => b.textContent.trim() === 'System') ||
      btns.find(b => /Has achievements|Set type|Game type/.test(b.textContent))
    );
  }

  function readSiteStyles() {
    const sys = findFilterButton();
    if (sys) {
      site.btn = sys.className;
      document.documentElement.style.setProperty('--ragc-accent', getComputedStyle(sys).color);
      const pb = document.querySelector('main nav[aria-label="pagination"] button');
      if (pb) site.pageBtn = pb.className;
      site.plusSvg = sys.querySelector('svg')?.cloneNode(true) || null;
      const g = getComputedStyle(sys.parentElement).columnGap;
      site.gap = g && g !== 'normal' ? g : '';
    }
    const withBadge = [...document.querySelectorAll('main button')].find(b =>
      /Set type|Has achievements/.test(b.textContent)
    );
    if (withBadge) {
      let badge = [...withBadge.querySelectorAll('span, div')].find(
        e => !e.children.length && /^(All Sets|Yes|No)$/.test(e.textContent.trim())
      );
      if (badge && getComputedStyle(badge).backgroundColor === 'rgba(0, 0, 0, 0)' && badge.parentElement !== withBadge) {
        badge = badge.parentElement;
      }
      if (badge && getComputedStyle(badge).backgroundColor !== 'rgba(0, 0, 0, 0)') site.badge = badge.className;
    }
    const search = document.getElementById('search-field');
    if (search) {
      site.input = search.className
        .split(/\s+/)
        .filter(c => !/(^|:)w-/.test(c) && c !== 'peer' && !/(^|:)h-\d/.test(c))
        .join(' ');
    }
    const wrap = getTable()?.parentElement;
    if (wrap) {
      const bg = getComputedStyle(wrap).backgroundColor;
      if (bg !== 'rgba(0, 0, 0, 0)') {
        site.panelBg = bg;
        document.documentElement.style.setProperty('--ragc-panel', bg);
      }
    }
  }

  const btnClass = extra => (site.btn || 'ragc-btn-fallback') + ' ragc-btn ' + (extra || '');
  const badgeClass = () => (site.badge || 'ragc-badge-fallback') + ' ragc-badge';

  // ───────────────────────── Styles ─────────────────────────
  function ensureStyle() {
    if (document.getElementById('ragc-style')) return;
    const s = el('style');
    s.id = 'ragc-style';
    s.textContent = `
      html.ragc-on main table > tbody:not(.ragc-cat) { display: none; }
      html:not(.ragc-on) main table > tbody.ragc-cat { display: none; }
      html.ragc-on.ragc-allpages main nav[aria-label="pagination"] { display: none; }
      html.ragc-on:not(.ragc-pagefail) [data-ragc-sitepager] { display: none !important; }
      .ragc-bar { position:relative; }
      .ragc-progress { position:absolute; left:0; bottom:0; height:2px; width:0; border-radius:2px;
        background:rgb(96 165 250); opacity:0; pointer-events:none; transition:width .3s ease, opacity .4s ease; }
      .ragc-progress.ragc-active { opacity:.9; }
      .ragc-size { height:32px; padding:0 8px; font-size:14px; width:auto !important; }

      .ragc-bar { display:flex; flex-wrap:wrap; align-items:center; gap:12px; }
      .ragc-bar.ragc-bar-fallback { background:#000; border-radius:6px; padding:10px; }
      .ragc-btn { display:inline-flex; align-items:center; gap:8px; white-space:nowrap; user-select:none; -webkit-user-select:none; }
      .ragc-btn-fallback { height:36px; padding:0 14px; border:1px dashed rgb(82 82 82); border-radius:6px;
        background:transparent; color:rgb(96 165 250); cursor:pointer; }
      .ragc-btn.ragc-active { border-style:solid !important; border-color:rgb(59 130 246 / .8) !important; }
      .ragc-dock-target.ragc-catoff { opacity:.45; }
      .ragc-about { display:flex; align-items:center; gap:12px; font-size:14px; }
      .ragc-about a { display:inline-flex; align-items:center; gap:6px; color:rgb(96 165 250); text-decoration:none; }
      .ragc-about a:hover { text-decoration:underline; }
      .ragc-sep { width:1px; align-self:stretch; margin:8px 0; background:rgb(82 82 82); }
      .ragc-badge-fallback { font-size:13px; padding:1px 6px; border-radius:3px; background:rgb(30 41 59); }
      .ragc-icon { display:inline-flex; opacity:.5; padding:2px; margin:0 -2px; border-radius:3px; }
      .ragc-icon:hover { opacity:1; }
      .ragc-icon.ragc-del:hover { color:rgb(239 68 68); }
      .ragc-spacer { flex:1; }

      .ragc-cat .ragc-head > td { padding:6px 8px 6px 10px !important; height:49px; font-weight:600; cursor:pointer;
        background:rgb(255 255 255 / .03); border-top:1px solid rgb(64 64 64 / .5); }
      .ragc-head-inner { display:flex; align-items:center; gap:8px; }
      .ragc-caret { display:inline-block; width:12px; opacity:.7; transition:transform .15s; }
      .ragc-collapsed .ragc-caret { transform:rotate(-90deg); }
      .ragc-grip { opacity:.35; font-size:15px; line-height:1; }
      tr:hover > td > .ragc-head-inner .ragc-grip, tr.ragc-game:hover .ragc-grip { opacity:.8; }
      .ragc-firstcell { display:flex !important; align-items:center; gap:6px; }
      .ragc-game, .ragc-head { user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; }
      /* "Drag games here": exactly as tall as a game row, so swapping one for the other
         never moves anything else on the page */
      tr.ragc-empty { height:var(--ragc-row-h, 49px); }
      tr.ragc-empty > td { text-align:center; font-style:italic; padding:0 8px !important;
        opacity:.45; transition:opacity .25s ease; }
      @starting-style { tr.ragc-empty > td { opacity:0; } }
      tr.ragc-empty .ragc-cellwrap { max-height:none; }
      tbody.ragc-cat:has(> tr.ragc-game:not(.ragc-float-hidden)) > tr.ragc-empty { display:none; }
      tbody.ragc-cat:has(> tr.ragc-shadow) > tr.ragc-empty { display:none; }

      /* Genre copies ("shadow copies"): the same game shown in one of its other genres */
      tr.ragc-shadow > td > .ragc-cellwrap { opacity:.5; }
      tr.ragc-shadow:hover > td > .ragc-cellwrap { opacity:.85; }
      tr.ragc-shadow { user-select:none; -webkit-user-select:none; }
      .ragc-shadow-tag { display:inline-flex; align-items:center; font-size:11px; line-height:16px; padding:0 6px;
        border-radius:4px; border:1px dashed rgb(115 115 115); cursor:pointer; white-space:nowrap; }
      .ragc-shadow-tag:hover { border-style:solid; border-color:rgb(96 165 250); color:rgb(96 165 250); }
      .ragc-copies { font-weight:400; font-size:12px; opacity:.55; }
      html.ragc-copy-tag tr.ragc-shadow > td > .ragc-cellwrap,
      html.ragc-copy-plain tr.ragc-shadow > td > .ragc-cellwrap { opacity:1; }
      html.ragc-copy-plain .ragc-shadow-tag, html.ragc-copy-plain .ragc-copies { display:none; }
      .ragc-grip-spacer { visibility:hidden; }
      html:not(.ragc-copy-plain) .ragc-grip-spacer { display:none; }

      /* Colour-coding: categories made from genres vs. from hubs */
      :root { --ragc-genre: rgb(167 139 250); --ragc-misc: rgb(251 191 36); --ragc-hub: rgb(45 212 191); }
      [data-src="genre"] { --ragc-c: var(--ragc-genre); }
      [data-src="hub"] { --ragc-c: var(--ragc-hub); }
      [data-src="misc"] { --ragc-c: var(--ragc-misc); }
      tbody.ragc-cat[data-src] > tr.ragc-head > td { box-shadow:inset 3px 0 0 var(--ragc-c);
        background:color-mix(in srgb, var(--ragc-c) 8%, transparent); }
      tbody.ragc-cat[data-src] > tr.ragc-game > td:first-child,
      tbody.ragc-cat[data-src] > tr.ragc-shadow > td:first-child {
        box-shadow:inset 3px 0 0 color-mix(in srgb, var(--ragc-c) 35%, transparent); }
      tbody.ragc-cat[data-src] .ragc-catname { color:var(--ragc-c); }
      .ragc-kind { font-size:10px; font-weight:600; text-transform:uppercase; letter-spacing:.06em; padding:1px 7px;
        border-radius:999px; color:var(--ragc-c); border:1px solid color-mix(in srgb, var(--ragc-c) 55%, transparent); }
      .ragc-chip[data-src]::before, .ragc-dock-target[data-src]::before { content:''; flex:none; width:8px; height:8px;
        border-radius:50%; background:var(--ragc-c); }

      html.ragc-nocolor { --ragc-genre: rgb(115 115 115); --ragc-misc: rgb(115 115 115); --ragc-hub: rgb(115 115 115); }
      html.ragc-nocolor tbody.ragc-cat[data-src] > tr.ragc-head > td { background:rgb(255 255 255 / .03); }
      html.ragc-nocolor tbody.ragc-cat[data-src] .ragc-catname { color:inherit; }

      /* Compact forms (Settings, Auto-sort) */
      .ragc-form { display:flex; flex-direction:column; gap:16px; }
      .ragc-row { display:flex; flex-direction:column; gap:7px; }
      .ragc-row-label { font-size:12px; text-transform:uppercase; letter-spacing:.06em; opacity:.55; }
      .ragc-row-line { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
      .ragc-row-line.ragc-col { flex-direction:column; align-items:flex-start; gap:8px; }
      .ragc-hint { font-size:12px; opacity:.6; line-height:1.4; }
      .ragc-seg { display:inline-flex; flex-wrap:wrap; gap:2px; padding:2px; border-radius:7px; border:1px solid rgb(64 64 64); }
      .ragc-seg > button { all:unset; box-sizing:border-box; cursor:pointer; padding:6px 13px; border-radius:5px; font-size:14px;
        color:rgb(212 212 212); transition:background-color .12s, color .12s, box-shadow .12s; }
      .ragc-seg > button:hover { background:rgb(255 255 255 / .06); }
      .ragc-seg > button:focus-visible { outline:2px solid rgb(96 165 250); }
      .ragc-seg > button.ragc-sel { --ragc-c: rgb(96 165 250); color:var(--ragc-c);
        background:color-mix(in srgb, var(--ragc-c) 16%, transparent);
        box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--ragc-c) 70%, transparent); }
      .ragc-seg > button.ragc-sel[data-src="genre"] { --ragc-c: var(--ragc-genre); }
      .ragc-seg > button.ragc-sel[data-src="hub"] { --ragc-c: var(--ragc-hub); }
      .ragc-seg > button.ragc-sel[data-src="misc"] { --ragc-c: var(--ragc-misc); }

      /* Hub picker */
      .ragc-hubtools { display:flex; align-items:center; gap:10px; }
      .ragc-linkbtn { all:unset; cursor:pointer; font-size:13px; color:rgb(96 165 250); }
      .ragc-linkbtn:hover { text-decoration:underline; }
      .ragc-hubrow { display:grid; grid-template-columns:auto 1fr auto; align-items:center; gap:10px; padding:7px 10px;
        border-radius:6px; border:1px solid rgb(64 64 64 / .6); cursor:pointer; transition:border-color .12s, background-color .12s; }
      .ragc-hubrow:hover { border-color:rgb(115 115 115); }
      .ragc-hubrow.ragc-picked-row { border-color:color-mix(in srgb, var(--ragc-hub) 60%, transparent);
        background:color-mix(in srgb, var(--ragc-hub) 8%, transparent); }
      .ragc-hubrow input { width:16px; height:16px; accent-color:var(--ragc-hub); }
      .ragc-hubrow > div { min-width:0; }
      .ragc-hubname { font-size:14px; }
      .ragc-hubex { font-size:12px; opacity:.5; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .ragc-preview { font-size:14px; font-weight:600; }
      .ragc-inline { display:inline-flex; align-items:center; gap:8px; font-size:14px; }
      .ragc-details { border-top:1px solid rgb(64 64 64 / .7); padding-top:12px; }
      .ragc-details > summary { cursor:pointer; font-size:13px; opacity:.7; user-select:none; }
      .ragc-details > summary:hover { opacity:1; }
      .ragc-details[open] > summary { margin-bottom:14px; }

      /* View picker */
      .ragc-viewbox { display:inline-flex; align-items:center; gap:4px; }
      .ragc-viewsel { max-width:220px; cursor:pointer; }
      .ragc-modal { max-height:calc(100vh - 32px); overflow:auto; }
      .ragc-modal:has(.ragc-wide) { max-width:560px; }
      .ragc-hubtypes { display:flex; flex-direction:column; gap:4px; max-height:320px; overflow:auto; padding-right:4px; }
      .ragc-hubtypes .ragc-check { padding:6px 8px; border-radius:6px; border:1px solid rgb(64 64 64 / .6); }
      .ragc-hubtypes .ragc-check:hover { border-color:rgb(115 115 115); }
      .ragc-hubtypes .ragc-hint { font-size:12px; opacity:.55; white-space:nowrap; }

      /* Progress panel for auto-sorting */
      .ragc-prog-panel { display:flex; flex-direction:column; gap:8px; min-width:280px; }
      .ragc-prog-track { height:4px; border-radius:2px; background:rgb(64 64 64); overflow:hidden; }
      .ragc-prog-fill { height:100%; width:0; background:rgb(96 165 250); transition:width .25s ease; }
      .ragc-prog-panel button { align-self:flex-end; }

      /* Gentle fade-in on the first render after loading */
      table.ragc-intro > tbody.ragc-cat, .ragc-bar.ragc-intro, .ragc-pager.ragc-intro {
        animation:ragc-fade .22s ease-out; }

      /* While dragging: every game row keeps its normal (non-hover) colour – no hover, no tint */
      html.ragc-freeze .ragc-cat > tr.ragc-game, html.ragc-freeze .ragc-cat > tr.ragc-game:hover {
        background-color:var(--ragc-row-bg) !important; outline:none !important; box-shadow:none !important; }
      html.ragc-freeze .ragc-cat > tr.ragc-game > td, html.ragc-freeze .ragc-cat > tr.ragc-game:hover > td {
        background-color:var(--ragc-cell-bg) !important; box-shadow:none !important; }

      /* "Continued" markers when a category spans pages */
      .ragc-cont { font-weight:400; font-size:12px; opacity:.6; }
      .ragc-more > td { text-align:center; font-size:12px; opacity:.55; padding:6px !important; }

      /* Pager under the table (custom view only) */
      .ragc-pager { display:flex; align-items:center; justify-content:center; gap:10px; padding:10px 0; }
      html:not(.ragc-on) .ragc-pager { display:none; }
      .ragc-pager { gap:6px; padding:14px 0 6px; }
      .ragc-pg { min-width:34px; justify-content:center; }
      .ragc-pg-current { outline:1px solid rgb(96 165 250) !important; color:rgb(96 165 250); }
      .ragc-pg-gap { opacity:.5; padding:0 4px; }

      /* Category manager: a panel next to the list */
      .ragc-mgr { position:fixed; top:0; right:0; z-index:9990; height:100vh; height:100dvh; margin:0; overflow:hidden; width:min(420px, 100vw); box-sizing:border-box;
        display:flex; flex-direction:column; gap:10px; padding:14px 0 0; background:var(--ragc-panel, #161616);
        border-left:1px solid rgb(64 64 64 / .8); box-shadow:-14px 0 34px rgb(0 0 0 / .45); font-size:14px;
        animation:ragc-slide .18s cubic-bezier(.2,0,0,1); }
      @keyframes ragc-slide { from { translate:40px 0; opacity:0; } }
      @media (min-width:1200px) { html.ragc-mgr-open body { padding-right:420px; } }
      @media (prefers-reduced-motion:reduce) { .ragc-mgr { animation:none; } }
      .ragc-mhead, .ragc-mline, .ragc-mtools { display:flex; align-items:center; gap:10px; padding:0 14px; }
      .ragc-mhead { gap:8px; }
      .ragc-mtitle { font-size:16px; }
      .ragc-mtools { flex-wrap:wrap; gap:4px 16px; }
      .ragc-mtools:empty { display:none; }
      .ragc-mline .ragc-check { margin-left:auto; font-size:13px; white-space:nowrap; }
      .ragc-mgr input[type="checkbox"] { appearance:auto; flex:none; width:15px; height:15px; margin:0; cursor:pointer;
        accent-color:var(--ragc-accent, rgb(59 130 246)); }
      .ragc-msearch, .ragc-mselect, .ragc-medit { box-sizing:border-box; height:34px; padding:0 10px; font-size:14px; color:inherit;
        background:rgb(0 0 0 / .35); border:1px solid rgb(82 82 82); border-radius:6px; }
      .ragc-msearch { margin:0 14px; flex:none; }
      .ragc-mselect { height:30px; padding:0 6px; font-size:13px; width:auto; min-width:0; cursor:pointer; }
      .ragc-mselect option { background:#161616; color:rgb(229 229 229); }
      .ragc-medit { flex:1; min-width:0; height:28px; padding:0 8px; }
      .ragc-msearch:focus, .ragc-mselect:focus-visible, .ragc-medit:focus { outline:none; box-shadow:none;
        border-color:var(--ragc-accent, rgb(96 165 250)); }

      .ragc-mlist { flex:1; min-height:0; overflow-y:auto; overscroll-behavior:contain; padding:0 8px 14px;
        border-top:1px solid rgb(64 64 64 / .6); }
      .ragc-mgh { position:sticky; top:0; z-index:1; display:flex; align-items:center; gap:8px; height:36px; padding:0 6px;
        background:var(--ragc-panel, #161616); }
      .ragc-mghname { all:unset; flex:1; display:flex; align-items:center; gap:7px; font-weight:600; cursor:pointer;
        color:var(--ragc-c, inherit); }
      html.ragc-nocolor .ragc-mghname { color:inherit; }
      .ragc-mghname:disabled { cursor:default; }
      .ragc-mcaret { transition:rotate .15s; }
      .ragc-closed .ragc-mcaret { rotate:-90deg; }
      .ragc-mrow { user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; display:flex; align-items:center; gap:8px; min-height:34px; padding:0 6px; border-radius:6px; }
      .ragc-mrow:hover, .ragc-mrow:focus-within { background:rgb(255 255 255 / .05); }
      .ragc-mrow.ragc-msel { background:color-mix(in srgb, var(--ragc-accent, rgb(59 130 246)) 14%, transparent); }
      .ragc-mrow.ragc-chosen { background:color-mix(in srgb, var(--ragc-accent, rgb(59 130 246)) 22%, transparent); }
      .ragc-mrow.ragc-ghost { opacity:.3; }
      .ragc-mfloat { opacity:.96 !important; background:#262626 !important; color:rgb(229 229 229); font-size:14px;
        box-shadow:0 10px 26px rgb(0 0 0 / .6); }
      .ragc-mgrip { cursor:grab; opacity:.35; touch-action:none; user-select:none; -webkit-user-select:none; padding:4px 2px; }
      .ragc-mrow:hover .ragc-mgrip { opacity:.8; }
      .ragc-mname { all:unset; flex:1; min-width:0; align-self:stretch; display:block; line-height:34px; cursor:pointer;
        overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .ragc-mname:hover { color:var(--ragc-accent, rgb(96 165 250)); }
      .ragc-moff .ragc-mname, .ragc-moff .ragc-mcount { opacity:.45; }
      .ragc-moff .ragc-mname { text-decoration:line-through; text-decoration-thickness:1px; }
      .ragc-mcount { min-width:30px; text-align:right; font-variant-numeric:tabular-nums; opacity:.7; }
      .ragc-macts { display:none; align-items:center; }
      .ragc-mrow:hover .ragc-macts, .ragc-mrow:focus-within .ragc-macts { display:flex; }
      @media (hover:none) { .ragc-macts { display:flex; }
        .ragc-mname { line-height:1.3; padding:8px 0; white-space:normal; align-self:center; } }
      .ragc-mi { all:unset; box-sizing:border-box; flex:none; display:inline-flex; align-items:center; justify-content:center;
        width:26px; height:26px; border-radius:5px; cursor:pointer; opacity:.6; }
      .ragc-mi:hover { opacity:1; background:rgb(255 255 255 / .1); }
      .ragc-mi.ragc-mon { opacity:1; color:var(--ragc-accent, rgb(96 165 250)); }
      .ragc-mi.ragc-mdel:hover { color:rgb(239 68 68); }
      .ragc-mi:focus-visible, .ragc-mname:focus-visible, .ragc-mghname:focus-visible, .ragc-mbtn:focus-visible {
        outline:2px solid var(--ragc-accent, rgb(96 165 250)); outline-offset:-2px; }
      .ragc-mnone { padding:34px 14px; text-align:center; display:flex; flex-direction:column; gap:10px; align-items:center; }

      .ragc-mbulk { padding:10px 14px 14px; border-top:1px solid rgb(82 82 82); background:rgb(255 255 255 / .04); }
      .ragc-mbulktop { display:flex; align-items:center; gap:10px; margin-bottom:9px; }
      .ragc-mbtns { display:flex; flex-wrap:wrap; gap:6px; }
      .ragc-mbtn { all:unset; box-sizing:border-box; padding:5px 10px; font-size:13px; border-radius:6px; cursor:pointer;
        border:1px solid rgb(82 82 82); }
      .ragc-mbtn:hover { background:rgb(255 255 255 / .08); border-color:rgb(140 140 140); }
      .ragc-mbtn:disabled { opacity:.35; pointer-events:none; }
      .ragc-mbtn.ragc-mdanger { color:rgb(248 113 113); }

      .ragc-mgr .ragc-linkbtn, .ragc-undo .ragc-linkbtn { color:var(--ragc-accent, rgb(96 165 250)); }
      .ragc-undo { display:flex; align-items:center; gap:16px; }
      html.ragc-mgr-open .ragc-toast { right:auto; left:20px; }
      @media (max-width:759px) { html.ragc-mgr-open .ragc-toast { bottom:auto; top:12px; left:12px; right:12px; } }
      tr.ragc-head { scroll-margin-top:90px; }
      tr.ragc-head.ragc-flash > td { animation:ragc-flash 1.4s ease-out; }
      @keyframes ragc-flash { 0%, 40% { background-color:color-mix(in srgb, var(--ragc-accent, rgb(96 165 250)) 30%, transparent); } }

      /* Settings dialog */
      .ragc-set-group { display:flex; flex-direction:column; gap:8px; }
      .ragc-set-label { font-size:12px; text-transform:uppercase; letter-spacing:.06em; opacity:.55; }
      .ragc-choices { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
      .ragc-choice { display:flex; flex-direction:column; gap:3px; padding:10px 12px; border-radius:6px; cursor:pointer;
        border:1px solid rgb(64 64 64); transition:border-color .12s, background-color .12s; }
      .ragc-choice:hover { border-color:rgb(115 115 115); }
      .ragc-choice.ragc-picked { border-color:rgb(96 165 250); background:rgb(59 130 246 / .1); }
      .ragc-choice b { font-size:14px; color:rgb(229 229 229); }
      .ragc-choice span { font-size:12px; opacity:.6; }
      .ragc-set-row { display:flex; align-items:center; justify-content:space-between; gap:12px; font-size:14px; }
      .ragc-set-row.ragc-off { opacity:.4; pointer-events:none; }
      .ragc-check { display:flex; align-items:center; gap:8px; font-size:14px; cursor:pointer; }
      .ragc-check input { width:16px; height:16px; accent-color:rgb(59 130 246); }
      .ragc-set-btns { display:flex; gap:8px; }

      /* Drop dock shown while dragging a game */
      .ragc-dock { position:fixed; right:16px; top:50%; translate:0 -50%; z-index:9997; display:flex; flex-direction:column;
        gap:6px; padding:10px; max-height:80vh; overflow:auto; border-radius:8px; border:1px solid rgb(64 64 64 / .8);
        background:#111; box-shadow:0 12px 34px rgb(0 0 0 / .6); animation:ragc-dock-in .18s cubic-bezier(.2,0,0,1); }
      .ragc-dock-title { font-size:11px; text-transform:uppercase; letter-spacing:.06em; opacity:.55; padding:2px 4px; }
      .ragc-dock-target { display:flex; align-items:center; gap:8px; min-width:170px; padding:7px 10px; border-radius:6px;
        border:1px dashed rgb(82 82 82); font-size:14px; transition:background-color .12s, border-color .12s, scale .12s; }
      .ragc-dock-target.ragc-hot { background:rgb(59 130 246 / .18); border-style:solid; border-color:rgb(96 165 250); scale:1.03; }
      .ragc-dock-target.ragc-disabled { opacity:.3; }
      .ragc-dock-sep { height:1px; background:rgb(64 64 64 / .8); margin:2px 0; }
      @keyframes ragc-dock-in { from { opacity:0; translate:12px -50%; } to { opacity:1; translate:0 -50%; } }
      .ragc-lift.ragc-vanish { opacity:0 !important; scale:.3 !important; }
      /* The slot the item will drop into is simply an empty gap */
      tr.ragc-game.ragc-chosen > td > *, tr.ragc-game.ragc-ghost > td > *, tr.ragc-game.ragc-landing > td > *,
      tbody.ragc-chosen > tr.ragc-head > td > *, tbody.ragc-ghost > tr.ragc-head > td > *, tbody.ragc-landing > tr.ragc-head > td > * {
        visibility:hidden; }

      /* The lifted copy that follows the pointer */
      .ragc-lift { position:fixed; z-index:9998; pointer-events:none; border-radius:6px; overflow:hidden;
        will-change:translate; transition:scale .18s cubic-bezier(.2,0,0,1), box-shadow .18s ease, opacity .18s ease; }
      .ragc-lift table { margin:0; }
      .ragc-lift tr > td { border-bottom:0 !important; }
      .ragc-lift.ragc-lifted { scale:1.02; opacity:.96;
        box-shadow:0 14px 34px rgb(0 0 0 / .6), 0 0 0 1px rgb(96 165 250 / .45); }
      .ragc-lift.ragc-snap { transition:translate .15s cubic-bezier(.2,0,0,1), scale .18s cubic-bezier(.2,0,0,1), box-shadow .18s ease, opacity .18s ease; }
      .ragc-lift.ragc-dropping { transition:translate .2s cubic-bezier(.2,0,0,1), scale .2s ease, box-shadow .2s ease, opacity .2s ease;
        scale:1; opacity:1; box-shadow:0 0 0 1px rgb(96 165 250 / 0); }

      .ragc-float-hidden { opacity:0 !important; }
      /* Smooth fold-up of all categories while one is being moved */
      .ragc-cellwrap { overflow:hidden; max-height:var(--h, none);
        transition:max-height .28s cubic-bezier(.2,0,0,1), opacity .2s ease; }
      tr.ragc-game > td, tr.ragc-shadow > td, tr.ragc-empty > td { transition:padding .28s cubic-bezier(.2,0,0,1); }
      tr.ragc-game, tr.ragc-empty { transition:border-bottom-width .28s ease; }
      table.ragc-catdrag tr.ragc-game > td, table.ragc-catdrag tr.ragc-shadow > td, table.ragc-catdrag tr.ragc-empty > td, table.ragc-catdrag tr.ragc-more > td {
        padding-top:0 !important; padding-bottom:0 !important; }
      table.ragc-catdrag .ragc-cellwrap { max-height:0; opacity:0 !important; }
      table.ragc-catdrag tr.ragc-game, table.ragc-catdrag tr.ragc-shadow, table.ragc-catdrag tr.ragc-empty, table.ragc-catdrag tr.ragc-more { border-bottom-width:0 !important; }
      tr.ragc-empty { transition:height .28s cubic-bezier(.2,0,0,1); }
      table.ragc-catdrag tr.ragc-empty { height:0; }
      table.ragc-catdrag tr.ragc-empty > td { opacity:0; }
      html.ragc-dragging, html.ragc-dragging * { cursor:grabbing !important; }

      .ragc-overlay { position:fixed; inset:0; z-index:9999; background:rgb(0 0 0 / .6);
        display:flex; align-items:center; justify-content:center; padding:16px; animation:ragc-fade .12s ease-out; }
      .ragc-modal { width:100%; max-width:440px; background:#161616; border:1px solid rgb(64 64 64 / .8);
        border-radius:8px; padding:18px; box-shadow:0 20px 50px rgb(0 0 0 / .6); display:flex; flex-direction:column; gap:12px; }
      .ragc-modal-title { margin:0; font-size:17px; font-weight:600; color:rgb(229 229 229); }
      .ragc-modal-msg { margin:0; font-size:14px; color:rgb(163 163 163); white-space:pre-line; }
      .ragc-field { width:100% !important; height:36px; }
      textarea.ragc-field { height:180px; padding:8px 10px; font-family:ui-monospace,monospace; font-size:12px; resize:vertical; }
      .ragc-input-fallback { border:1px solid rgb(38 38 38); border-radius:6px; background:#0a0a0a; color:inherit; padding:0 10px; }
      .ragc-modal-actions { display:flex; justify-content:flex-end; gap:8px; margin-top:4px; }
      .ragc-danger { background:rgb(185 28 28) !important; color:#fff !important; }
      .ragc-btn.ragc-reset, .ragc-btn.ragc-reset:hover { color:rgb(248 113 113) !important; }
      .ragc-toast { position:fixed; bottom:20px; right:20px; z-index:10000; background:#161616; color:rgb(229 229 229);
        border:1px solid rgb(64 64 64 / .8); border-radius:6px; padding:10px 14px; font-size:14px;
        box-shadow:0 8px 24px rgb(0 0 0 / .5); transition:opacity .3s; animation:ragc-fade .15s ease-out; }
      .ragc-toast-out { opacity:0; }
      @keyframes ragc-fade { from { opacity:0 } to { opacity:1 } }
    `;
    (document.head || document.documentElement).appendChild(s);
  }

  // ───────────────────────── On-site dialogs ─────────────────────────
  function modal({ title, message, input = null, textarea = null, okText = 'OK', cancelText = 'Cancel', danger = false, readOnly = false, extra = [], body = null }) {
    return new Promise(resolve => {
      const overlay = el('div', 'ragc-overlay');
      const panel = el('div', 'ragc-modal');
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');
      if (site.panelBg) panel.style.backgroundColor = site.panelBg;

      panel.append(el('h3', 'ragc-modal-title', title));
      if (message) panel.append(el('p', 'ragc-modal-msg', message));

      let field = null;
      if (input !== null) {
        field = el('input', (site.input || 'ragc-input-fallback') + ' ragc-field');
        field.type = 'text';
        field.value = input;
        field.maxLength = 60;
      } else if (textarea !== null) {
        field = el('textarea', (site.input || 'ragc-input-fallback') + ' ragc-field');
        field.value = textarea;
        field.readOnly = readOnly;
        field.spellcheck = false;
      }
      if (field) panel.append(field);

      const actions = el('div', 'ragc-modal-actions');
      const close = v => {
        overlay.remove();
        resolve(v);
      };
      if (body) panel.append(typeof body === 'function' ? body(close) : body);
      for (const x of extra) {
        const b = el('button', 'btn-base btn-base--ghost btn-base--size-sm', x.label);
        b.type = 'button';
        b.addEventListener('click', () => x.onClick(field, close));
        actions.append(b);
      }
      if (extra.length) actions.append(el('span', 'ragc-spacer'));
      if (cancelText) {
        const cancel = el('button', 'btn-base btn-base--ghost btn-base--size-sm', cancelText);
        cancel.type = 'button';
        cancel.addEventListener('click', () => close(null));
        actions.append(cancel);
      }
      const ok = el('button', 'btn-base btn-base--default btn-base--size-sm' + (danger ? ' ragc-danger' : ''), okText);
      ok.type = 'button';
      ok.addEventListener('click', () => close(field ? field.value : true));
      actions.append(ok);
      panel.append(actions);
      overlay.append(panel);

      overlay.addEventListener('mousedown', e => {
        if (e.target === overlay) close(null);
      });
      // Keep keys (e.g. the site's "/" search shortcut) from leaking to the page.
      overlay.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          close(null);
        } else if (e.key === 'Enter' && (!field || field.tagName === 'INPUT')) {
          e.preventDefault();
          ok.click();
        }
      });

      document.body.append(overlay);
      if (field) {
        field.focus();
        field.select?.();
      } else ok.focus();
    });
  }

  function toast(msg) {
    const t = el('div', 'ragc-toast', msg);
    if (site.panelBg) t.style.backgroundColor = site.panelBg;
    document.body.append(t);
    setTimeout(() => t.classList.add('ragc-toast-out'), 1800);
    setTimeout(() => t.remove(), 2200);
  }

  // ───────────────────────── Drag & drop plumbing ─────────────────────────
  let dragging = false;
  let pendingSave = null; // 'table' | 'manager' | null
  let finishTimer = null;
  let suppressClickUntil = 0;
  let lastPt = null;

  const baseDrag = {
    animation: 220,
    easing: 'cubic-bezier(0.2, 0, 0, 1)',
    forceFallback: true, // pointer-based drag: mouse wheel keeps working, same on Firefox/Chrome/touch
    fallbackTolerance: 3,
    delay: LONG_PRESS_MS, // long press to pick up (mouse and touch)
    delayOnTouchOnly: false,
    touchStartThreshold: 6,
    scroll: true, // auto-scroll near the window edge
    scrollSensitivity: 100,
    scrollSpeed: 20,
    bubbleScroll: true,
    ghostClass: 'ragc-ghost',
    chosenClass: 'ragc-chosen',
  };

  // ── Row colours while dragging ──
  const rowColors = { row: '', cell: '' };
  let pendingDock = null;

  function freezeRowColors() {
    // Read the normal colour from the hidden site rows (never hovered)
    const ref = getSiteBody(getTable())?.rows[0];
    if (!ref) return;
    rowColors.row = getComputedStyle(ref).backgroundColor;
    rowColors.cell = ref.cells[0] ? getComputedStyle(ref.cells[0]).backgroundColor : 'transparent';
    const h = document.documentElement;
    h.style.setProperty('--ragc-row-bg', rowColors.row);
    h.style.setProperty('--ragc-cell-bg', rowColors.cell);
    h.classList.add('ragc-freeze');
  }

  // ── Drop dock: move a game to another page or straight into a category ──
  let dock = null;

  function dockTarget(label, action, opts = {}) {
    const t = el('div', 'ragc-dock-target' + (opts.disabled ? ' ragc-disabled' : ''));
    t.dataset.action = action;
    if (opts.cat) t.dataset.cat = opts.cat;
    if (opts.src) t.dataset.src = opts.src;
    t.append(el('span', null, label));
    if (opts.badge != null) t.append(el('span', 'ragc-spacer'), el('span', badgeClass(), opts.badge));
    return t;
  }

  function showDock() {
    hideDock();
    if (!state.customMode) return;
    dock = el('div', 'ragc-dock');
    if (site.panelBg) dock.style.backgroundColor = site.panelBg;
    if (view.pages > 1) {
      dock.append(el('div', 'ragc-dock-title', `Page ${view.page + 1} of ${view.pages}`));
      dock.append(dockTarget('▲  Previous page', 'prev', { disabled: view.page === 0 }));
      dock.append(dockTarget('▼  Next page', 'next', { disabled: view.page >= view.pages - 1 }));
      dock.append(el('div', 'ragc-dock-sep'));
    }
    dock.append(el('div', 'ragc-dock-title', 'Move to category'));
    for (const cat of [...state.categories].sort((a, b) => !!b.pinned - !!a.pinned)) {
      const n = catCount(cat);
      const t = dockTarget(cat.name, 'cat', { cat: cat.id, src: cat.src, badge: String(n) });
      if (cat.hidden) {
        t.classList.add('ragc-catoff');
        t.title = 'This category is turned off – the game will be moved there but not shown';
      }
      dock.append(t);
    }
    document.body.append(dock);
    // Long list: hold the game near the top or bottom edge of the panel to scroll it
    const d = dock;
    edgeScroll(d, () => dock === d, highlightDock);
  }

  // While `alive()`, scroll `box` when the pointer is near its top or bottom edge
  function edgeScroll(box, alive, onScroll) {
    const step = () => {
      if (!alive()) return;
      const b = box.getBoundingClientRect();
      if (lastPt && box.scrollHeight > box.clientHeight && lastPt.x >= b.left && lastPt.x <= b.right) {
        const up = b.top + 45 - lastPt.y;
        const down = lastPt.y - (b.bottom - 45);
        const by = up > 0 ? -Math.min(14, 3 + up / 4) : down > 0 ? Math.min(14, 3 + down / 4) : 0;
        if (by) {
          box.scrollTop += by;
          onScroll?.();
        }
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function hideDock() {
    dock?.remove();
    dock = null;
  }

  function dockTargetAt(pt) {
    if (!dock || !pt) return null;
    return document.elementFromPoint(pt.x, pt.y)?.closest('.ragc-dock-target') || null;
  }

  function highlightDock() {
    const hit = dockTargetAt(lastPt);
    for (const t of dock.querySelectorAll('.ragc-dock-target')) {
      t.classList.toggle('ragc-hot', t === hit && !t.classList.contains('ragc-disabled'));
    }
  }

  function applyDock({ el: target, id }) {
    if (!id) return renderAll();
    const action = target.dataset.action;
    if (action === 'cat') {
      const cat = getCat(target.dataset.cat);
      const src = catOfGame(id);
      if (cat && src) {
        src.games = src.games.filter(g => g !== id);
        cat.games.push(id);
        save();
        toast(`Moved to "${cat.name}"`);
      }
    } else if (action === 'prev' || action === 'next') {
      const dir = action === 'prev' ? -1 : 1;
      const per = perPage();
      const t = dir < 0 ? view.page * per - 1 : (view.page + 1) * per;
      moveToIndex(id, t);
      view.page = Math.max(0, view.page + dir);
    }
    renderAll();
  }

  // Ordered list of the games that take up page slots (present, in expanded categories)
  function flatList() {
    const out = [];
    for (const cat of state.categories) {
      if (cat.collapsed || cat.hidden) continue;
      for (const id of cat.games) if (presentIds.has(id)) out.push({ id, cat });
    }
    return out;
  }

  function moveToIndex(id, t) {
    const src = catOfGame(id);
    if (!src) return;
    src.games = src.games.filter(g => g !== id);
    const flat = flatList();
    if (flat.length && t < flat.length) {
      const tgt = flat[Math.max(0, t)];
      tgt.cat.games.splice(tgt.cat.games.indexOf(tgt.id), 0, id);
    } else if (flat.length) {
      const last = flat[flat.length - 1];
      last.cat.games.splice(last.cat.games.indexOf(last.id) + 1, 0, id);
    } else getCat(UNCAT).games.push(id);
    save();
  }

  // ── Lifted preview ──
  let lift = null;

  function makeLift(src) {
    const row = src.matches('tbody') ? src.querySelector('.ragc-head') : src;
    const table = src.closest('table');
    if (!row || !table) return;
    const rect = row.getBoundingClientRect();

    const wrap = el('div', 'ragc-lift');
    const t = el('table', table.className);
    t.style.width = rect.width + 'px';
    t.style.tableLayout = 'fixed';
    const tb = el('tbody');
    const copy = row.cloneNode(true);
    copy.classList.remove('ragc-chosen', 'ragc-ghost');
    [...row.cells].forEach((c, i) => {
      if (copy.cells[i]) copy.cells[i].style.width = c.getBoundingClientRect().width + 'px';
    });
    tb.append(copy);
    t.append(tb);
    wrap.append(t);
    Object.assign(wrap.style, {
      left: rect.left + 'px',
      top: rect.top + 'px',
      width: rect.width + 'px',
      backgroundColor: rowColors.row && rowColors.row !== 'rgba(0, 0, 0, 0)' ? rowColors.row : site.panelBg || '#0a0a0a',
    });
    document.body.append(wrap);
    requestAnimationFrame(() => wrap.classList.add('ragc-lifted'));

    lift = {
      el: wrap,
      src,
      width: rect.width,
      height: rect.height,
      left: rect.left,
      top: rect.top,
      startX: lastPt ? lastPt.x : rect.left,
      // Vertically centre the copy on the pointer: the drag library swaps rows by pointer
      // position, so this makes a row move exactly when the copy covers half of it.
      startY: rect.top + rect.height / 2,
    };
    wrap.classList.add('ragc-snap');
    moveLift();
    setTimeout(() => wrap.classList.remove('ragc-snap'), 160);
  }

  function moveLift() {
    if (!lift || !lastPt) return;
    lift.el.style.translate = `${lastPt.x - lift.startX}px ${lastPt.y - lift.startY}px`;
  }

  // Glide the preview into the item's final spot, then remove it.
  // Keep an element at the same spot on screen while the layout above it animates.
  function anchorScroll(elm, ms) {
    const top0 = elm.getBoundingClientRect().top;
    const end = performance.now() + ms;
    return new Promise(res => {
      const step = () => {
        const d = elm.getBoundingClientRect().top - top0;
        if (Math.abs(d) > 0.5) window.scrollBy(0, d);
        if (performance.now() < end) requestAnimationFrame(step);
        else res();
      };
      requestAnimationFrame(step);
    });
  }

  function measureRows(table) {
    for (const w of table.querySelectorAll(':scope > tbody.ragc-cat .ragc-cellwrap')) {
      w.style.setProperty('--h', w.scrollHeight + 'px');
    }
    void table.offsetHeight; // commit the measured heights before animating
  }

  async function landLift(into = null) {
    if (!lift) return;
    const l = lift;
    lift = null;
    if (into) {
      // Shrink into the dock target that was dropped on
      const r = into.getBoundingClientRect();
      l.el.classList.add('ragc-dropping', 'ragc-vanish');
      l.el.classList.remove('ragc-lifted');
      l.el.style.translate = `${r.left + r.width / 2 - (l.left + l.width / 2)}px ${r.top + r.height / 2 - (l.top + l.height / 2)}px`;
      await new Promise(res => setTimeout(res, 210));
    } else if (l.src.isConnected) {
      l.src.classList.add('ragc-landing');
      const table = l.src.closest('table');
      const target = l.src.matches('tbody') ? l.src.querySelector('.ragc-head') : l.src;
      let anchoring = null;
      if (table?.classList.contains('ragc-catdrag') && target) {
        // Smoothly unfold the categories again, keeping the dropped header still on screen
        table.classList.remove('ragc-catdrag');
        anchoring = anchorScroll(target, 320);
      }
      if (target) {
        const r = target.getBoundingClientRect();
        l.el.classList.remove('ragc-lifted');
        l.el.classList.add('ragc-dropping');
        l.el.style.translate = `${r.left - l.left}px ${r.top - l.top}px`;
        await Promise.all([new Promise(res => setTimeout(res, 210)), anchoring]);
      }
    }
    l.el.remove();
  }

  // Sortable also fires "unchoose"/"end" for a plain click (before the long-press delay ran out).
  // Only react when an item was really picked up, otherwise normal clicks would be swallowed.
  let picked = false;

  function dragEvents(kind, extra = {}) {
    return {
      onChoose: e => {
        picked = true;
        dragging = true;
        freezeRowColors();
        document.documentElement.classList.add('ragc-dragging');
        if (extra.lift) makeLift(e.item);
        if (extra.dock && state.showDock) showDock();
        extra.onChoose?.(e);
      },
      onUnchoose: () => {
        if (!picked) return;
        suppressClickUntil = Date.now() + 400;
        queueFinish();
      },
      onEnd: e => {
        if (!picked) return;
        suppressClickUntil = Date.now() + 400;
        pendingSave = kind;
        if (extra.dock) {
          const hit = dockTargetAt(lastPt);
          if (hit && !hit.classList.contains('ragc-disabled')) pendingDock = { el: hit, id: e.item.dataset.id };
        }
        queueFinish();
      },
    };
  }


  function queueFinish() {
    clearTimeout(finishTimer);
    finishTimer = setTimeout(async () => {
      picked = false;
      const dockHit = pendingDock;
      pendingDock = null;
      await landLift(dockHit ? dockHit.el : null);
      hideDock();
      dragging = false;
      document.documentElement.classList.remove('ragc-dragging', 'ragc-freeze');
      getTable()?.classList.remove('ragc-catdrag');
      const what = pendingSave;
      pendingSave = null;
      if (dockHit) applyDock(dockHit);
      else if (what === 'manager') saveManagerOrder();
      else if (what === 'table') saveFromDom();
      else renderAll();
    }, 0);
  }

  // Track the pointer so a wheel scroll mid-drag re-targets the drop position.
  for (const t of ['pointerdown', 'mousedown', 'touchstart', 'pointermove', 'mousemove', 'touchmove']) {
    document.addEventListener(
      t,
      e => {
        const p = e.touches ? e.touches[0] : e;
        if (!p) return;
        lastPt = { x: p.clientX, y: p.clientY };
        moveLift();
        if (dock) highlightDock();
      },
      { capture: true, passive: true }
    );
  }
  window.addEventListener(
    'scroll',
    () => {
      if (!dragging || !lastPt) return;
      const opts = { clientX: lastPt.x, clientY: lastPt.y, bubbles: true, cancelable: true };
      document.dispatchEvent(
        window.PointerEvent ? new PointerEvent('pointermove', opts) : new MouseEvent('mousemove', opts)
      );
    },
    { capture: true, passive: true }
  );

  // A long press / drag must not count as a click (no navigation, no collapse toggle).
  document.addEventListener(
    'click',
    e => {
      if (Date.now() < suppressClickUntil && e.target.closest('.ragc-cat, .ragc-bar, .ragc-mgr')) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true
  );

  // ───────────────────────── Category bar ─────────────────────────
  let bar = null;
  let presentIds = new Set();

  function findFilterRow() {
    const search = document.getElementById('search-field');
    const btn = findFilterButton();
    if (!search || !btn) return null;
    let n = btn;
    while (n.parentElement && !n.parentElement.contains(search)) n = n.parentElement;
    return n.parentElement ? n : null;
  }

  function styleBarLike(box) {
    bar.className = 'ragc-bar';
    const cs = box ? getComputedStyle(box) : null;
    if (cs && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') {
      for (const p of ['backgroundColor', 'borderRadius', 'padding', 'border', 'boxShadow']) bar.style[p] = cs[p];
    } else bar.classList.add('ragc-bar-fallback');
    if (site.gap) bar.style.gap = site.gap;
  }

  function ensureBar() {
    if (bar && bar.isConnected) return;
    readSiteStyles();
    bar = bar || el('div', 'ragc-bar');
    const filterRow = findFilterRow();
    if (filterRow) {
      styleBarLike(filterRow);
      filterRow.after(bar);
    } else {
      const wrap = getTable()?.parentElement;
      if (!wrap) return;
      styleBarLike(null);
      wrap.before(bar);
    }
    renderBar();
  }

  function siteButton(label, title, onClick, { icon = null, badge = null, extra = '' } = {}) {
    const b = el('button', btnClass(extra));
    b.type = 'button';
    if (title) b.title = title;
    if (icon) b.append(icon);
    b.append(el('span', null, label));
    if (badge != null) b.append(el('span', 'ragc-sep'), el('span', badgeClass(), badge));
    b.addEventListener('click', e => {
      e.preventDefault();
      onClick(e);
    });
    return b;
  }

  function iconBtn(markup, title, onClick, extra = '') {
    const i = el('span', 'ragc-icon ' + extra);
    i.setAttribute('role', 'button');
    i.title = title;
    i.append(svg(markup));
    i.addEventListener('click', e => {
      e.stopPropagation();
      onClick();
    });
    return i;
  }

  function renderBar() {
    if (!bar) return;
    bar.replaceChildren();

    bar.append(
      siteButton(
        'Custom order',
        state.customMode
          ? "Showing your categories – click to use the site's sorting"
          : 'Click to show your categories',
        () => setMode(!state.customMode),
        { badge: state.customMode ? 'On' : 'Off', extra: state.customMode ? 'ragc-active' : '' }
      )
    );

    bar.append(viewPicker());

    const manage = siteButton('Categories', 'Find, turn on/off, reorder, merge and delete your categories', toggleManager, {
      icon: svg(ICON_LIST),
      badge: String(state.categories.length),
      extra: 'ragc-mgr-btn',
    });
    manage.setAttribute('aria-expanded', String(!!mgr.el));
    bar.append(manage);

    // Shortcuts: only the categories pinned in the manager
    for (const cat of state.categories.filter(c => c.pinned)) {
      const chip = siteButton(cat.name, 'Jump to this category', () => jumpTo(cat.id), {
        badge: String(catCount(cat)),
        extra: 'ragc-chip',
      });
      if (cat.src) chip.dataset.src = cat.src;
      if (cat.hidden) chip.style.opacity = '.5';
      bar.append(chip);
    }

    bar.append(
      siteButton('Auto-sort', 'Sort your games into categories by genre or by hub', openAutoSort, {
        icon: svg(ICON_TAG),
      })
    );
    bar.append(el('span', 'ragc-spacer'));
    const prog = el('div', 'ragc-progress');
    bar.append(prog);
    updateStatus();
    bar.append(
      siteButton('Settings', 'View, page size, export / import', openSettings, { icon: svg(ICON_GEAR) })
    );
  }

  function setMode(on) {
    state.customMode = on;
    save();
    document.documentElement.classList.toggle('ragc-on', on);
    renderBar();
  }

  function toggleCat(catId) {
    const cat = getCat(catId);
    if (!cat) return;
    cat.hidden = !cat.hidden;
    save();
    renderAll();
    toast(cat.hidden ? `"${cat.name}" turned off` : `"${cat.name}" turned on`);
  }

  function jumpTo(catId) {
    if (!state.customMode) setMode(true);
    const cat = getCat(catId);
    if (cat && (cat.collapsed || cat.hidden)) {
      if (cat.hidden) toast(`"${cat.name}" turned on`);
      cat.collapsed = false;
      cat.hidden = false;
      save();
    }
    view.page = pageOfCat(catId);
    renderAll();
    const head = getTable()?.querySelector(`:scope > tbody.ragc-cat[data-cat="${CSS.escape(catId)}"] > tr.ragc-head`);
    if (!head) return;
    head.scrollIntoView({ behavior: 'smooth', block: 'start' });
    head.classList.add('ragc-flash');
  }

  async function addCat() {
    const name = ((await modal({ title: 'New category', input: '', okText: 'Create' })) || '').trim();
    if (name) createCat(name);
  }

  function createCat(name) {
    const idx = state.categories.findIndex(c => c.id === UNCAT);
    const cat = { id: newId(), name, collapsed: false, hidden: false, pinned: false, games: [], shadows: [] };
    state.categories.splice(idx < 0 ? state.categories.length : idx, 0, cat);
    save();
    renderAll();
    toast(`"${name}" created`);
    if (!mgr.el) return;
    mgr.q = mgr.search.value = '';
    renderManager();
    mgr.list.querySelector(`[data-cat="${cat.id}"]`)?.scrollIntoView({ block: 'center' });
  }

  // ───────────────────────── Category manager (side panel) ─────────────────────────
  // One place for everything about categories: find, jump, turn on/off, rename, pin, reorder,
  // merge, delete – one at a time or many at once. The list stays usable next to it.
  const mgr = {
    el: null,
    list: null,
    count: null,
    tools: null,
    bulk: null,
    search: null,
    q: '',
    show: 'all', // all | on | off | empty | pinned
    sel: new Set(), // ticked category ids
    last: null, // last ticked row, for Shift+click ranges
    flat: [], // ids of the rows as shown, top to bottom
    editing: null,
    draft: '',
    rendering: false,
    sortables: [],
  };
  const NARROW = () => window.innerWidth < 760;

  // "Super Mario World (Hacks)" → group "Hacks". Only for hub categories, and only when the ending
  // is a kind of hub (or used at least twice), so "Sonic (1991)" doesn't become a group of its own.
  const splitName = name => {
    const m = name.match(/^(.+\S)\s*\(([^()]+)\)$/);
    return m ? { base: m[1], type: m[2].trim() } : null;
  };
  function mgrGroups(cats) {
    const uses = new Map();
    for (const c of state.categories) {
      const p = c.src === 'hub' && splitName(c.name);
      if (p) uses.set(p.type, (uses.get(p.type) || 0) + 1);
    }
    const groups = new Map();
    for (const cat of cats) {
      let key = 'own';
      let label = 'My own';
      let short = cat.name;
      if (cat.id === UNCAT) key = UNCAT;
      else if (cat.src) {
        key = cat.src;
        label = KIND_NAME[cat.src];
        const p = cat.src === 'hub' && splitName(cat.name);
        if (p && (uses.get(p.type) > 1 || state.hubTypes.includes(p.type))) {
          key = 'hub:' + p.type;
          label = p.type;
          short = p.base;
        }
      }
      if (!groups.has(key)) groups.set(key, { key, label, src: cat.src, items: [] });
      groups.get(key).items.push({ cat, short });
    }
    return [...groups.values()];
  }

  // Everything as the panel would show it without search/filter: groups in order of first appearance
  function mgrLayout(cats) {
    const { sort, group } = state.mgr;
    const groups = group
      ? mgrGroups(cats)
      : [{ key: 'all', label: '', items: cats.map(cat => ({ cat, short: cat.name })) }];
    const isUncat = x => (x.cat.id === UNCAT ? 1 : 0);
    if (sort !== 'manual') {
      const byName = (a, b) => a.short.localeCompare(b.short, undefined, { numeric: true, sensitivity: 'base' });
      for (const g of groups) {
        g.items.sort(
          (a, b) => isUncat(a) - isUncat(b) || (sort === 'size' ? catCount(b.cat) - catCount(a.cat) : 0) || byName(a, b)
        );
      }
    }
    return groups;
  }

  function mgrFiltered() {
    const words = mgr.q.toLowerCase().split(/\s+/).filter(Boolean);
    return state.categories.filter(c => {
      if (mgr.show === 'on' && c.hidden) return false;
      if (mgr.show === 'off' && !c.hidden) return false;
      if (mgr.show === 'empty' && catCount(c)) return false;
      if (mgr.show === 'pinned' && !c.pinned) return false;
      const n = c.name.toLowerCase();
      return words.every(w => n.includes(w));
    });
  }

  function toggleManager() {
    if (mgr.el) closeManager();
    else openManager();
  }

  function closeManager() {
    if (!mgr.el) return;
    mgr.sortables.forEach(s => s.destroy());
    mgr.sortables = [];
    mgr.editing = null;
    mgr.sel.clear();
    mgr.last = null;
    mgr.rendering = true; // removing a focused field fires "blur"
    mgr.el.remove();
    mgr.rendering = false;
    mgr.el = null;
    document.documentElement.classList.remove('ragc-mgr-open');
    bar?.querySelector('.ragc-mgr-btn')?.setAttribute('aria-expanded', 'false');
  }

  // A real <button> with an icon, so it also works with the keyboard
  function mgrIcon(markup, title, onClick, cls = '') {
    const b = el('button', 'ragc-mi ' + cls);
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.append(svg(markup));
    b.addEventListener('click', onClick);
    return b;
  }

  function mgrSelect(title, options, value, onPick) {
    const s = el('select', 'ragc-mselect');
    s.title = title;
    s.setAttribute('aria-label', title);
    for (const [v, label] of options) {
      const o = el('option', null, label);
      o.value = v;
      o.selected = v === value;
      s.append(o);
    }
    s.addEventListener('change', () => onPick(s.value));
    return s;
  }

  function openManager() {
    ensureStyle();
    Object.assign(mgr, { q: '', show: 'all', editing: null, last: null });
    const p = (mgr.el = el('div', 'ragc-mgr')); // not <aside>: the site styles those
    p.setAttribute('role', 'complementary');
    p.setAttribute('aria-label', 'Categories');
    // Keep keys (e.g. the site's "/" search shortcut) from leaking to the page
    p.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key !== 'Escape') return;
      if (mgr.q) {
        mgr.q = mgr.search.value = '';
        renderManager();
      } else if (mgr.sel.size) {
        mgr.sel.clear();
        renderManager();
      } else closeManager();
    });

    const head = el('div', 'ragc-mhead');
    mgr.count = el('span', 'ragc-hint');
    head.append(
      el('strong', 'ragc-mtitle', 'Categories'),
      mgr.count,
      el('span', 'ragc-spacer'),
      mgrIcon(ICON_PLUS, 'New category', () => addCat()),
      mgrIcon(ICON_X, 'Close', closeManager)
    );

    mgr.search = el('input', 'ragc-msearch');
    mgr.search.type = 'search';
    mgr.search.placeholder = 'Find a category…  (Enter jumps to the first)';
    mgr.search.setAttribute('aria-label', 'Find a category');
    mgr.search.addEventListener('input', () => {
      mgr.q = mgr.search.value.trim();
      renderManager();
      mgr.list.scrollTop = 0;
    });
    mgr.search.addEventListener('keydown', e => {
      if (e.key === 'Enter' && mgr.flat.length) mgrJump(mgr.flat[0]);
    });

    const set = (k, v) => {
      state.mgr[k] = v;
      save();
      renderManager();
    };
    const line = el('div', 'ragc-mline');
    line.append(
      mgrSelect(
        'Which categories to show here',
        [['all', 'All'], ['on', 'Turned on'], ['off', 'Turned off'], ['empty', 'Empty'], ['pinned', 'Pinned']],
        mgr.show,
        v => {
          mgr.show = v;
          renderManager();
        }
      ),
      mgrSelect(
        'How to sort them here',
        [['manual', 'List order'], ['name', 'A – Z'], ['size', 'Most games']],
        state.mgr.sort,
        v => set('sort', v)
      ),
      checkbox('Group by kind', state.mgr.group, v => set('group', v))
    );

    mgr.tools = el('div', 'ragc-mtools');
    mgr.list = el('div', 'ragc-mlist');
    mgr.bulk = el('div', 'ragc-mbulk');
    p.append(head, mgr.search, line, mgr.tools, mgr.list, mgr.bulk);
    document.body.append(p);
    document.documentElement.classList.add('ragc-mgr-open');
    bar?.querySelector('.ragc-mgr-btn')?.setAttribute('aria-expanded', 'true');
    renderManager();
    if (matchMedia('(hover: hover)').matches) mgr.search.focus(); // no keyboard popping up on phones
  }

  function mgrJump(id) {
    if (NARROW()) closeManager(); // the panel covers the list there
    jumpTo(id);
  }

  function renderManager() {
    if (!mgr.el) return;
    for (const id of [...mgr.sel]) if (!getCat(id)) mgr.sel.delete(id);
    if (mgr.editing && !getCat(mgr.editing)) mgr.editing = null;
    mgr.sortables.forEach(s => s.destroy());
    mgr.sortables = [];

    const all = state.categories;
    const off = all.filter(c => c.hidden).length;
    mgr.count.textContent = `${all.length}${off ? ` · ${off} off` : ''}`;

    // Actions on the whole list
    const tools = [];
    if (all.some(c => !c.collapsed)) tools.push(linkBtn('Fold all', () => foldCats(all, true)));
    if (all.some(c => c.collapsed)) tools.push(linkBtn('Unfold all', () => foldCats(all, false)));
    if (off) tools.push(linkBtn('Turn all on', () => showCats(all, true)));
    const order = mgrLayout(all).flatMap(g => g.items.map(x => x.cat.id));
    if (order.some((id, i) => all[i].id !== id)) {
      const b = linkBtn('Use this order in the list', () =>
        withUndo('List rearranged', () => all.sort((a, b2) => order.indexOf(a.id) - order.indexOf(b2.id)))
      );
      b.title = 'Arrange the categories in your list exactly like they are shown here (groups and sorting)';
      tools.push(b);
    }
    mgr.tools.replaceChildren(...tools);

    // Rows
    const filtering = !!mgr.q || mgr.show !== 'all';
    const groups = mgrLayout(mgrFiltered());
    const scroll = mgr.list.scrollTop;
    mgr.flat = [];
    const out = [];
    for (const g of groups) {
      const closed = !filtering && state.mgr.closed.includes(g.key);
      if (state.mgr.group && g.key !== UNCAT) out.push(mgrGroupHead(g, closed, filtering));
      if (closed) continue;
      const box = el('div', 'ragc-mgroup');
      for (const it of g.items) {
        mgr.flat.push(it.cat.id);
        box.append(mgrRow(it));
      }
      out.push(box);
      if (state.mgr.sort === 'manual') {
        const sortable = Sortable.create(box, {
          ...baseDrag,
          filter: '.ragc-mi, input', // buttons, tick box and name field are not for dragging
          preventOnFilter: false,
          draggable: '.ragc-mrow',
          direction: 'vertical',
          fallbackOnBody: true,
          fallbackClass: 'ragc-mfloat',
          scroll: false, // edgeScroll does it: only the panel scrolls, not the page behind it
          ...dragEvents('manager', {
            onChoose: () => edgeScroll(mgr.list, () => dragging && !!mgr.el),
          }),
        });
        // Hold anywhere on the row to pick it up (like games); the grip picks it up right away
        for (const t of ['pointerdown', 'touchstart', 'mousedown']) {
          box.addEventListener(
            t,
            e => sortable.option('delay', e.target.closest('.ragc-mgrip') ? 0 : LONG_PRESS_MS),
            { capture: true, passive: true }
          );
        }
        mgr.sortables.push(sortable);
      }
    }
    if (!groups.length) {
      const none = el('div', 'ragc-mnone');
      none.append(el('div', null, mgr.q ? `No category matches "${mgr.q}"` : 'No categories here'));
      if (mgr.q) none.append(linkBtn(`Create "${mgr.q}"`, () => createCat(mgr.q)));
      out.push(none);
    }
    mgr.rendering = true;
    mgr.list.replaceChildren(...out);
    mgr.rendering = false;
    mgr.list.scrollTop = scroll;
    const edit = mgr.list.querySelector('.ragc-medit');
    if (edit) edit.focus({ preventScroll: true });
    renderBulk();
  }

  function mgrGroupHead(g, closed, filtering) {
    const ids = g.items.map(x => x.cat.id);
    const h = el('div', 'ragc-mgh');
    if (g.src) h.dataset.src = g.src;
    const cb = el('input');
    cb.type = 'checkbox';
    const n = ids.filter(id => mgr.sel.has(id)).length;
    cb.checked = n === ids.length;
    cb.indeterminate = n > 0 && n < ids.length;
    cb.title = `Select all in "${g.label}"`;
    cb.setAttribute('aria-label', cb.title);
    cb.addEventListener('change', () => {
      ids.forEach(id => (cb.checked ? mgr.sel.add(id) : mgr.sel.delete(id)));
      renderManager();
    });
    const name = el('button', 'ragc-mghname' + (closed ? ' ragc-closed' : ''));
    name.type = 'button';
    name.disabled = filtering;
    name.setAttribute('aria-expanded', String(!closed));
    name.append(el('span', 'ragc-mcaret', '▾'), el('span', null, g.label), el('span', 'ragc-hint', String(ids.length)));
    name.addEventListener('click', () => {
      const c = state.mgr.closed;
      state.mgr.closed = closed ? c.filter(k => k !== g.key) : [...c, g.key];
      save();
      renderManager();
    });
    const anyOn = g.items.some(x => !x.cat.hidden);
    h.append(
      cb,
      name,
      mgrIcon(
        anyOn ? ICON_EYE : ICON_EYE_OFF,
        anyOn ? `Turn off all of "${g.label}"` : `Turn on all of "${g.label}"`,
        () => showCats(g.items.map(x => x.cat), !anyOn)
      )
    );
    return h;
  }

  function mgrRow({ cat, short }) {
    const id = cat.id;
    const row = el('div', 'ragc-mrow' + (cat.hidden ? ' ragc-moff' : '') + (mgr.sel.has(id) ? ' ragc-msel' : ''));
    row.dataset.cat = id;
    if (cat.src) row.dataset.src = cat.src;

    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = mgr.sel.has(id);
    cb.title = 'Select (Shift+click selects everything in between)';
    cb.setAttribute('aria-label', `Select "${cat.name}"`);
    cb.addEventListener('click', e => {
      const on = cb.checked;
      const a = mgr.flat.indexOf(mgr.last);
      const b = mgr.flat.indexOf(id);
      const range = e.shiftKey && a >= 0 ? mgr.flat.slice(Math.min(a, b), Math.max(a, b) + 1) : [id];
      range.forEach(x => (on ? mgr.sel.add(x) : mgr.sel.delete(x)));
      mgr.last = id;
      setTimeout(renderManager, 0); // after the browser has finished ticking the box
    });
    row.append(cb);

    if (state.mgr.sort === 'manual') {
      const grip = el('span', 'ragc-mgrip', '⠿');
      grip.title = 'Drag to reorder (or hold anywhere on the row)';
      row.append(grip);
    }

    if (mgr.editing === id) {
      const f = el('input', 'ragc-medit');
      f.type = 'text';
      f.maxLength = 60;
      f.value = mgr.draft;
      f.setAttribute('aria-label', 'New name');
      let done = false;
      const finish = ok => {
        if (done || mgr.rendering) return;
        done = true;
        mgr.editing = null;
        const name = f.value.trim();
        const c = getCat(id);
        if (ok && name && c && name !== c.name) withUndo(`Renamed to "${name}"`, () => (c.name = name));
        else renderManager();
      };
      f.addEventListener('input', () => (mgr.draft = f.value));
      f.addEventListener('blur', () => finish(true));
      f.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') finish(false);
      });
      row.append(f);
      return row;
    }

    const name = el('button', 'ragc-mname', short);
    name.type = 'button';
    name.title = `${cat.name}\n${cat.hidden ? 'Turned off – click to turn it on and jump to it' : 'Click to jump to it'}${state.mgr.sort === 'manual' ? ' · hold and drag to reorder' : ''}`;
    name.addEventListener('click', () => mgrJump(id));

    const acts = el('span', 'ragc-macts');
    acts.append(
      mgrIcon(ICON_PIN, cat.pinned ? 'Unpin from the toolbar' : 'Pin to the toolbar', () => {
        cat.pinned = !cat.pinned;
        save();
        renderBar();
        renderManager();
      }, cat.pinned ? 'ragc-mon' : ''),
      mgrIcon(ICON_PENCIL, 'Rename', () => {
        mgr.editing = id;
        mgr.draft = cat.name;
        renderManager();
        mgr.list.querySelector('.ragc-medit')?.select();
      })
    );
    if (id !== UNCAT) acts.append(mgrIcon(ICON_X, 'Delete', () => deleteCats([id]), 'ragc-mdel'));
    row.append(
      name,
      acts,
      mgrIcon(
        cat.hidden ? ICON_EYE_OFF : ICON_EYE,
        cat.hidden ? 'Turn on (show in the list)' : 'Turn off (hide from the list)',
        () => toggleCat(id),
        'ragc-meye'
      ),
      el('span', 'ragc-mcount', String(catCount(cat)))
    );
    return row;
  }

  // Bar at the bottom of the panel while categories are ticked
  function renderBulk() {
    const cats = state.categories.filter(c => mgr.sel.has(c.id));
    mgr.bulk.style.display = cats.length ? '' : 'none';
    if (!cats.length) return mgr.bulk.replaceChildren();
    const unseen = cats.filter(c => !mgr.flat.includes(c.id)).length;
    const real = cats.filter(c => c.id !== UNCAT);
    const btn = (label, title, fn, { cls = '', off = false } = {}) => {
      const b = el('button', 'ragc-mbtn ' + cls, label);
      b.type = 'button';
      b.title = title;
      b.disabled = off;
      b.addEventListener('click', fn);
      return b;
    };
    const top = el('div', 'ragc-mbulktop');
    top.append(
      el('strong', null, `${cats.length} selected`),
      el('span', 'ragc-hint', unseen ? `${unseen} of them not visible right now` : ''),
      el('span', 'ragc-spacer'),
      linkBtn('Clear', () => {
        mgr.sel.clear();
        renderManager();
      })
    );
    const acts = el('div', 'ragc-mbtns');
    acts.append(
      btn('Show only these', 'Turn these on and every other category off', () => showOnly(cats)),
      btn('Turn on', 'Show them in the list', () => showCats(cats, true), { off: cats.every(c => !c.hidden) }),
      btn('Turn off', 'Hide them from the list', () => showCats(cats, false), { off: cats.every(c => c.hidden) }),
      btn('Fold', 'Collapse them in the list', () => foldCats(cats, true), { off: cats.every(c => c.collapsed) }),
      btn('Unfold', 'Open them in the list', () => foldCats(cats, false), { off: cats.every(c => !c.collapsed) }),
      btn('Move to top', 'Put them first in the list', () => moveCats(cats, true)),
      btn('Move to bottom', 'Put them last in the list', () => moveCats(cats, false)),
      btn('Merge…', 'Combine them into one category', () => mergeCats(real), { off: real.length < 2 }),
      btn('Delete…', 'Delete them', () => deleteCats(real.map(c => c.id)), { cls: 'ragc-mdanger', off: !real.length })
    );
    mgr.bulk.replaceChildren(top, acts);
  }

  // ── Actions (all of them can be undone) ──
  const nCats = list => (list.length === 1 ? `"${list[0].name}"` : `${list.length} categories`);

  function withUndo(msg, change) {
    const before = JSON.stringify(serialize());
    change();
    save();
    renderAll();
    dropUndo();
    const t = el('div', 'ragc-toast ragc-undo');
    if (site.panelBg) t.style.backgroundColor = site.panelBg;
    t.append(
      el('span', null, msg),
      linkBtn('Undo', () => {
        dropUndo();
        state = normalize(JSON.parse(before));
        save();
        renderAll();
        toast('Undone');
      })
    );
    document.body.append(t);
    undoToast = t;
    setTimeout(() => {
      if (undoToast === t) dropUndo();
    }, 9000);
  }

  function showCats(cats, on) {
    withUndo(`${nCats(cats)} turned ${on ? 'on' : 'off'}`, () => cats.forEach(c => (c.hidden = !on)));
  }

  function showOnly(cats) {
    view.page = 0;
    withUndo(`Showing only ${nCats(cats)}`, () => state.categories.forEach(c => (c.hidden = !cats.includes(c))));
  }

  function foldCats(cats, fold) {
    withUndo(`${nCats(cats)} ${fold ? 'folded' : 'unfolded'}`, () => cats.forEach(c => (c.collapsed = fold)));
  }

  function moveCats(cats, toTop) {
    withUndo(`${nCats(cats)} moved to the ${toTop ? 'top' : 'bottom'}`, () => {
      const rest = state.categories.filter(c => !cats.includes(c));
      // "Bottom" still leaves Uncategorized last if it was last
      const end = rest[rest.length - 1]?.id === UNCAT ? rest.length - 1 : rest.length;
      rest.splice(toTop ? 0 : end, 0, ...cats);
      state.categories = rest;
    });
  }

  async function mergeCats(cats) {
    const biggest = [...cats].sort((a, b) => catCount(b) - catCount(a))[0];
    const name = (
      (await modal({
        title: `Merge ${cats.length} categories`,
        message: `${cats.slice(0, 6).map(c => '• ' + c.name).join('\n')}${cats.length > 6 ? `\n… and ${cats.length - 6} more` : ''}\n\nAll their games end up in one category with this name:`,
        input: biggest.name,
        okText: 'Merge',
      })) || ''
    ).trim();
    const target = getCat(biggest.id);
    const others = cats.map(c => getCat(c.id)).filter(c => c && c !== target);
    if (!name || !target || !others.length) return;
    mgr.sel.clear();
    withUndo(`Merged into "${name}"`, () => {
      target.name = name;
      for (const c of others) {
        target.games.push(...c.games);
        target.shadows.push(...c.shadows);
      }
      state.categories = state.categories.filter(c => !others.includes(c));
    });
  }

  async function deleteCats(ids) {
    const cats = ids.filter(id => id !== UNCAT).map(getCat).filter(Boolean);
    if (!cats.length) return;
    const ok = await modal({
      title: cats.length === 1 ? 'Delete category?' : `Delete ${cats.length} categories?`,
      message:
        `${cats.slice(0, 6).map(c => '• ' + c.name).join('\n')}${cats.length > 6 ? `\n… and ${cats.length - 6} more` : ''}\n\n` +
        `Games that also have a copy in another category stay there, the rest move to "${getCat(UNCAT).name}". Nothing is removed from your Want to Play list.`,
      okText: 'Delete',
      danger: true,
    });
    const gone = cats.map(c => getCat(c.id)).filter(Boolean);
    if (!ok || !gone.length) return;
    withUndo(`${nCats(gone)} deleted`, () => {
      state.categories = state.categories.filter(c => !gone.includes(c));
      for (const id of gone.flatMap(c => c.games)) {
        const other = state.categories.find(c => c.id !== UNCAT && c.shadows.includes(id));
        (other || getCat(UNCAT)).games.push(id); // save() drops the copy that became the real entry
      }
    });
  }

  // After dragging in the panel: the rows of each group keep the places they had in the list as a
  // whole, only their order among each other changes. So this also works while grouped or filtered.
  function saveManagerOrder() {
    if (!mgr.list) return renderAll();
    const rows = [...mgr.list.querySelectorAll('.ragc-mrow')].map(r => r.dataset.cat);
    if (rows.join() === mgr.flat.join()) return renderAll(); // put back where it was
    withUndo('Order changed', () => {
      for (const box of mgr.list.querySelectorAll('.ragc-mgroup')) {
        const cats = [...box.querySelectorAll('.ragc-mrow')].map(r => getCat(r.dataset.cat)).filter(Boolean);
        const slots = cats.map(c => state.categories.indexOf(c)).sort((a, b) => a - b);
        const next = [...state.categories];
        slots.forEach((slot, i) => (next[slot] = cats[i]));
        state.categories = next;
      }
    });
  }

  function exportJson() {
    return JSON.stringify(
      { app: 'ra-wtp-categories', version: 2, exportedAt: new Date().toISOString(), ...serialize() },
      null,
      2
    );
  }

  function downloadFile(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = el('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function copyText(text) {
    try {
      GM_setClipboard(text);
      toast('Copied to clipboard');
    } catch {
      toast('Copy failed – select the text and copy it by hand');
    }
  }

  async function openSettings() {
    const o = {
      viewMode: state.viewMode,
      pageSize: state.pageSize,
      copyStyle: state.copyStyle,
      colorCode: state.colorCode,
      showDock: state.showDock,
    };
    let after = null;

    const ok = await modal({
      title: 'Settings',
      okText: 'Save',
      body: close => {
        const form = el('div', 'ragc-form ragc-wide');

        // List layout
        const perPageBox = el('label', 'ragc-inline');
        perPageBox.append(sizeSelect([25, 50, 100, 200], o.pageSize, v => (o.pageSize = v)), el('span', null, 'games per page'));
        perPageBox.style.display = o.viewMode === 'pages' ? '' : 'none';
        const listHint = hintEl();
        const listSeg = segmented(
          [
            ['infinite', 'One long list', 'Every game on one page.'],
            ['pages', 'Pages', 'Split into pages. While dragging, the "Move to" panel can send a game to the previous/next page.'],
          ],
          o.viewMode,
          v => {
            o.viewMode = v;
            perPageBox.style.display = v === 'pages' ? '' : 'none';
          },
          listHint
        );

        // Copies
        const copyHint = hintEl();
        const copySeg = segmented(
          [
            ['faded', 'Faded', 'Copies are dimmed and carry a "copy" tag (click it to make that category the real one).'],
            ['tag', 'Tag only', 'Copies look normal but carry a "copy" tag (click it to make that category the real one).'],
            ['plain', 'Normal', 'No marking – the game simply shows up in every category it fits, and counts there.'],
          ],
          o.copyStyle,
          v => (o.copyStyle = v),
          copyHint
        );

        // Backup
        const exp = siteButton('Export', 'Save your setup to a file', () => {
          after = exportState;
          close(null);
        }, { icon: svg(ICON_DOWNLOAD) });
        const imp = siteButton('Import', 'Load a setup from a file', () => {
          after = importState;
          close(null);
        }, { icon: svg(ICON_UPLOAD) });
        const reset = siteButton('Reset…', 'Delete all views, categories and settings', () => {
          after = resetAll;
          close(null);
        }, { icon: svg(ICON_X), extra: 'ragc-reset' });

        form.append(
          formRow('List', [listSeg, perPageBox], listHint),
          formRow('Copies (games in several categories)', [copySeg], copyHint),
          formRow(
            'Display',
            [
              checkbox('Colour-code genre and hub categories', o.colorCode, v => (o.colorCode = v)),
              checkbox('Show the "Move to" panel while dragging a game', o.showDock, v => (o.showDock = v)),
            ],
            null,
            { col: true }
          ),
          formRow('Backup & reset', [exp, imp, el('span', 'ragc-spacer'), reset], 'Export all views, categories and settings to a file and import them on your other device – or reset to a clean start.'),
          formRow('About', [aboutLine()], 'Updates install automatically through your userscript manager.')
        );
        return form;
      },
    });

    if (after) return after();
    if (!ok) return;
    const layoutChanged = o.viewMode !== state.viewMode || o.pageSize !== state.pageSize;
    Object.assign(state, o);
    save();
    if (layoutChanged) view.page = 0;
    renderAll();
    toast('Settings saved');
  }

  function aboutLine() {
    const box = el('div', 'ragc-about');
    const a = el('a');
    a.href = REPO_URL;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.append(svg(ICON_GITHUB), el('span', null, 'GitHub'));
    box.append(el('span', null, `Version ${scriptVersion()}`), a);
    return box;
  }

  async function resetAll() {
    let wipePages = false;
    const n = Object.keys(pageInfo).length;
    const ok = await modal({
      title: 'Reset everything?',
      message:
        'Deletes all views, categories, copies and settings on this device and starts fresh, as if the script was just installed.\nYour Want to Play list on RetroAchievements is not touched.',
      okText: 'Reset',
      danger: true,
      body: () =>
        checkbox(
          `Also forget the game pages already read (${n}) – Auto-sort will download them again`,
          false,
          v => (wipePages = v)
        ),
      extra: [
        {
          label: 'Export first',
          onClick: (_f, close) => {
            close(null);
            exportState();
          },
        },
      ],
    });
    if (!ok) return;
    state = normalize(null);
    view.page = 0;
    save();
    GM_setValue(CACHE_KEY, {}); // saved rows of the other list pages – reloaded on the next visit
    if (wipePages) {
      for (const k of Object.keys(pageInfo)) delete pageInfo[k];
      savePageInfo();
    }
    document.documentElement.classList.toggle('ragc-on', state.customMode);
    renderAll();
    toast(wipePages ? 'Everything reset, including the saved game pages' : 'Everything reset');
  }

  async function exportState() {
    const json = exportJson();
    const date = new Date().toISOString().slice(0, 10);
    const ok = await modal({
      title: 'Export',
      message:
        'Your categories, the game order, collapsed states and settings.\nDownload the file (or copy the text) and use Import on your other device.',
      textarea: json,
      readOnly: true,
      okText: 'Download file',
      cancelText: 'Close',
      extra: [{ label: 'Copy', onClick: () => copyText(json) }],
    });
    if (!ok) return;
    downloadFile(`ra-want-to-play-categories-${date}.json`, json);
    toast('Settings file downloaded');
  }

  function pickFile() {
    return new Promise(resolve => {
      const input = el('input');
      input.type = 'file';
      input.accept = '.json,application/json,text/plain';
      input.addEventListener('change', async () => {
        const f = input.files?.[0];
        resolve(f ? await f.text() : null);
      });
      input.click();
    });
  }

  async function importState() {
    const txt = await modal({
      title: 'Import settings',
      message: 'Choose an exported file or paste its text.\nThis replaces the categories on this device.',
      textarea: '',
      okText: 'Import',
      extra: [
        {
          label: 'Choose file…',
          onClick: async field => {
            const t = await pickFile();
            if (t != null) field.value = t;
          },
        },
      ],
    });
    if (!txt || !txt.trim()) return;
    let parsed;
    try {
      parsed = JSON.parse(txt);
      if (!parsed || !(Array.isArray(parsed.categories) || Array.isArray(parsed.views)))
        throw new Error('This is not a categories export.');
    } catch (e) {
      modal({ title: 'Import failed', message: e.message, cancelText: null });
      return;
    }
    const fileViews = Array.isArray(parsed.views) ? parsed.views : [{ categories: parsed.categories }];
    const nv = fileViews.length;
    const n = fileViews.reduce((sum, v) => sum + (Array.isArray(v?.categories) ? v.categories.length : 0), 0);
    const sure = await modal({
      title: 'Replace your categories?',
      message: `The file has ${nv} view${nv === 1 ? '' : 's'} with ${n} categor${n === 1 ? 'y' : 'ies'}. Your current setup on this device will be overwritten.`,
      okText: 'Replace',
      danger: true,
    });
    if (!sure) return;
    state = normalize(parsed);
    view.page = 0;
    save();
    document.documentElement.classList.toggle('ragc-on', state.customMode);
    renderAll();
    toast('Settings imported');
  }

  // ───────────────────────── All pages ─────────────────────────
  // The site shows at most one page (up to 200 games). For the custom view we load every page
  // of the list (with the current filters) in the background and merge the rows.
  const PAGE_PARAMS = ['page[number]', 'page'];
  const SIZE_PARAM = 'page[size]';
  const BIG_PAGE = 200; // the site's maximum page size → as few requests as possible
  const REQUEST_GAP_MS = 400; // pause between requests, one request at a time
  const CACHE_TTL_MS = 30 * 60 * 1000; // re-check other pages at most every 30 min (unless the list changed)
  const CACHE_KEY = 'ragc_pages_cache_v2';
  const PENDING_REMOVE = 'ragc_pending_remove';
  const multi = {
    key: null,
    rows: new Map(), // gameId -> row element (from the cache or another page)
    pageOf: new Map(), // gameId -> page number (in pages of `fetchSize`)
    fetchSize: 0, // page size used when the pages were fetched (0 = site default)
    loading: false,
    silent: false,
    done: 0,
    pages: 0,
    error: null,
    param: GM_getValue('ragc_page_param', null),
    bigPages: GM_getValue('ragc_big_pages_v2', null), // true/false once tested
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // Requests to the site. Chrome: a normal fetch, as before. Firefox runs userscripts from the
  // extension, so a plain fetch arrives without the login cookie or with a foreign origin, and the
  // site answers 403. There the userscript manager's own request (GM_xmlhttpRequest) goes first,
  // then the page's fetch, then the plain one. The first one that works is used from then on.
  const IS_FIREFOX = /firefox/i.test(navigator.userAgent);
  let netMethod = null;
  // The page's own window (Firefox: unsafeWindow / wrappedJSObject), or null if we already run in it
  const pageWin = () => {
    try {
      if (typeof unsafeWindow !== 'undefined' && unsafeWindow && unsafeWindow !== window) return unsafeWindow;
    } catch {
      /* not granted */
    }
    try {
      return window.wrappedJSObject || null;
    } catch {
      return null;
    }
  };
  const NET = {
    // The page's own fetch: sent exactly like the site's requests (origin, referrer, cookies)
    win: async url => {
      const w = pageWin();
      if (!w || typeof w.fetch !== 'function') throw new Error('page fetch not reachable');
      const r = await w.fetch(String(url));
      const text = String(await r.text());
      return { status: r.status, ok: r.ok, url: String(r.url), text };
    },
    // Last resort: open the page in a hidden frame – a normal page load, so it always counts as the site
    frame: url =>
      new Promise((resolve, reject) => {
        const f = document.createElement('iframe');
        f.className = 'ragc-frame';
        f.setAttribute('aria-hidden', 'true');
        f.tabIndex = -1;
        f.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:600px;border:0;visibility:hidden;pointer-events:none';
        let to = null;
        const done = (fn, v) => {
          clearTimeout(to);
          f.remove();
          fn(v);
        };
        to = setTimeout(() => done(reject, new Error('timeout')), 45000);
        f.addEventListener('load', () => {
          try {
            const d = f.contentDocument;
            if (!d || !d.documentElement) return done(reject, new Error('frame not readable'));
            done(resolve, { status: 200, ok: true, url: String(f.contentWindow.location.href), text: d.documentElement.outerHTML });
          } catch (e) {
            done(reject, e);
          }
        });
        f.src = url;
        document.body.append(f);
      }),
    gm: url =>
      new Promise((resolve, reject) => {
        if (typeof GM_xmlhttpRequest !== 'function') return reject(new Error('GM_xmlhttpRequest not available'));
        GM_xmlhttpRequest({
          method: 'GET',
          url,
          headers: { Accept: 'text/html', Referer: location.href },
          anonymous: false, // send the login cookie
          timeout: 30000,
          onload: r =>
            resolve({ status: r.status, ok: r.status >= 200 && r.status < 300, url: r.finalUrl || url, text: r.responseText || '' }),
          onerror: () => reject(new Error('network error')),
          ontimeout: () => reject(new Error('timeout')),
        });
      }),
    page: async url => {
      // eslint-disable-next-line no-undef
      if (typeof content === 'undefined' || !content || typeof content.fetch !== 'function') throw new Error('no content.fetch');
      // eslint-disable-next-line no-undef
      const r = await content.fetch(url, { credentials: 'include', headers: { Accept: 'text/html' } });
      return { status: r.status, ok: r.ok, url: r.url, text: await r.text() };
    },
    plain: async url => {
      const r = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'text/html' } });
      return { status: r.status, ok: r.ok, url: r.url, text: await r.text() };
    },
  };
  // `good(response)` decides whether a method worked; otherwise the next one is tried.
  async function httpGet(url, good = r => r.ok) {
    const abs = new URL(url, location.href).toString();
    const order = netMethod ? [netMethod] : IS_FIREFOX
        ? ['win', 'page', 'gm', 'frame', 'plain']
        : ['plain', 'win', 'gm', 'frame'];
    const errors = [];
    let lastRes = null;
    for (const m of order) {
      try {
        const r = await NET[m](abs);
        lastRes = r;
        if (good(r)) {
          if (netMethod !== m) console.info('[RA Categories] loading pages with:', m);
          netMethod = m;
          return r;
        }
        errors.push(`${m}: HTTP ${r.status}${r.ok ? ' (no games in the answer – signed out?)' : ''}`);
      } catch (e) {
        errors.push(`${m}: ${e.message}`);
      }
    }
    if (lastRes && netMethod) return lastRes; // known-good method, just a bad answer (e.g. 429): caller decides
    throw new Error(errors.join(' · '));
  }

  // How many games the list has with the current filters, or null if the page doesn't say.
  // Handles "340 of 1,200 games", "1–25 of 340 games", "Showing 1-25 of 340" and any
  // thousands separator (".", ",", "'", thin/no-break spaces – Firefox formats some of these differently).
  function readFilteredTotal() {
    const txt = document.querySelector('main')?.textContent || '';
    const N = "(\\d(?:[.,'\u2019\u00a0\u202f\u2009]?\\d)*)";
    const num = v => parseInt(v.replace(/\D/g, ''), 10);
    const ranged = txt.match(new RegExp(N + '\\s*[-\u2013\u2014]\\s*' + N + '\\s+of\\s+' + N, 'i'));
    if (ranged) return num(ranged[3]); // "1–25 of 340" → 340
    const m = txt.match(new RegExp(N + '\\s+of\\s+' + N + '\\s+games?', 'i'));
    return m ? num(m[1]) : null; // "340 of 1,200 games" → 340 (filtered count)
  }

  // Does the site's own pager offer more than one page? (works even while it is hidden)
  function siteHasMorePages() {
    const nav = document.querySelector('main nav[aria-label="pagination"]');
    if (!nav) return false;
    const nums = [...nav.querySelectorAll('button, a')].map(b => parseInt(b.textContent.trim(), 10)).filter(n => n > 1);
    if (nums.length) return true;
    const next = [...nav.querySelectorAll('button, a')].find(b =>
      /next/i.test((b.getAttribute('aria-label') || '') + ' ' + (b.title || '') + ' ' + b.textContent)
    );
    return !!next && !next.disabled && next.getAttribute('aria-disabled') !== 'true';
  }

  // Names of the URL's query parameters. Read from the plain string: in Firefox's userscript
  // sandbox u.searchParams.keys() "is not iterable", which stopped all other pages from loading.
  function paramNames(u) {
    const names = [];
    for (const part of u.search.replace(/^\?/, '').split('&')) {
      if (!part) continue;
      let k = part.split('=')[0].replace(/\+/g, ' ');
      try {
        k = decodeURIComponent(k);
      } catch {
        /* keep it as it is */
      }
      if (!names.includes(k)) names.push(k);
    }
    return names;
  }

  function baseUrl() {
    const u = new URL(location.href);
    // keep the filters; drop page number, page size and sorting
    for (const k of paramNames(u)) {
      if (/^page(\[(number|size)\])?$/.test(k) || k === 'sort') u.searchParams.delete(k);
    }
    return u;
  }

  async function fetchPage(param, n, size = 0) {
    const u = baseUrl();
    u.searchParams.set(param, String(n));
    if (size) u.searchParams.set(SIZE_PARAM, String(size));
    let rows = [];
    // Page 1 must contain games – an empty answer means that way of asking doesn't work (signed out)
    const res = await httpGet(u.toString(), r => (r.ok && (rows = parseRows(r.text)).length > 0) || (r.ok && n > 1));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return rows;
  }

  function parseRows(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const t = doc.querySelector('main table.table-highlight') || doc.querySelector('main table');
    const rows = t?.tBodies[0] ? [...t.tBodies[0].rows] : [];
    return rows.map(r => [gameIdOf(r), r]).filter(([id]) => id);
  }

  // One-time checks (remembered): which URL parameter selects the page, and whether 200 per page works.
  async function detectParam() {
    if (multi.param) return multi.param;
    for (const p of PAGE_PARAMS) {
      const a = await fetchPage(p, 1);
      await sleep(REQUEST_GAP_MS);
      const b = await fetchPage(p, 2);
      const ids1 = new Set(a.map(([id]) => id));
      if (a.length && b.length && b.some(([id]) => !ids1.has(id))) {
        multi.param = p;
        GM_setValue('ragc_page_param', p);
        return p;
      }
      await sleep(REQUEST_GAP_MS);
    }
    throw new Error('page parameter not found');
  }

  // ── Cache: { [filters]: { at, total, fetchSize, rows: [[id, page, html]] } }, newest 3 kept ──
  function readCache() {
    const c = GM_getValue(CACHE_KEY, null);
    return c && typeof c === 'object' ? c : {};
  }

  function writeCacheEntry(base, entry) {
    try {
      const c = readCache();
      c[base] = entry;
      const keep = Object.entries(c)
        .sort((x, y) => y[1].at - x[1].at)
        .slice(0, 3);
      GM_setValue(CACHE_KEY, Object.fromEntries(keep));
    } catch (e) {
      console.warn('[RA Categories] cache not saved', e);
    }
  }

  function applyCacheEntry(entry) {
    const tpl = document.createElement('template');
    tpl.innerHTML = '<table><tbody>' + entry.rows.map(r => r[2]).join('') + '</tbody></table>';
    const trs = [...tpl.content.querySelectorAll('tbody > tr')];
    const rows = new Map();
    const pageOf = new Map();
    trs.forEach((tr, i) => {
      const [id, page] = entry.rows[i] || [];
      if (id && gameIdOf(tr) === id) {
        rows.set(id, tr);
        pageOf.set(id, page);
      }
    });
    if (!rows.size) return false;
    multi.rows = rows;
    multi.pageOf = pageOf;
    multi.fetchSize = entry.fetchSize || 0;
    return true;
  }

  // A game removed through the custom view: drop it from the cache too, so no reload of all pages is needed.
  function forgetGame(id) {
    const c = readCache();
    let changed = false;
    for (const entry of Object.values(c)) {
      const before = entry.rows.length;
      entry.rows = entry.rows.filter(r => r[0] !== id);
      if (entry.rows.length !== before) {
        entry.total = Math.max(0, (entry.total || 0) - 1);
        changed = true;
      }
    }
    if (changed) GM_setValue(CACHE_KEY, c);
    multi.rows.delete(id);
    multi.pageOf.delete(id);
  }

  function cachedLooksMultiPage() {
    return !!readCache()[baseUrl().search];
  }

  // Returns true when the set of rows changed (so the view must be redrawn).
  function checkPages() {
    const siteCount = getSiteBody(getTable())?.rows.length || 0;
    let total = readFilteredTotal();
    const more = siteHasMorePages();
    if (total != null && total <= siteCount) total = more ? null : total; // text and pager disagree: trust the pager
    if (siteCount === 0 || (!more && (total == null || total <= siteCount))) {
      // Everything fits on one page – nothing to fetch
      const had = multi.rows.size > 0;
      multi.key = null;
      multi.rows.clear();
      multi.pageOf.clear();
      multi.error = null;
      document.documentElement.classList.remove('ragc-allpages', 'ragc-pagefail');
      return had;
    }
    const base = baseUrl().search;
    const key = base + '|' + (total ?? '?') + '|' + siteCount;
    if (multi.key === key || multi.loading) return false;
    multi.key = key;

    const entry = readCache()[base];
    if (entry && Array.isArray(entry.rows) && entry.rows.length && applyCacheEntry(entry)) {
      document.documentElement.classList.add('ragc-allpages');
      const fresh = entry.total === total && Date.now() - entry.at < CACHE_TTL_MS;
      if (!fresh) loadAllPages(key, base, total, siteCount, true); // refresh quietly
      return true;
    }
    loadAllPages(key, base, total, siteCount, false);
    return false;
  }

  async function loadAllPages(key, base, total, siteCount, silent) {
    multi.loading = true;
    multi.silent = silent;
    multi.error = null;
    multi.done = 0;
    multi.pages = total ? Math.ceil(total / Math.max(1, siteCount)) : 0; // 0 = not known yet
    updateStatus();
    const rows = new Map();
    const pageOf = new Map();
    const add = (list, n) => {
      for (const [id, r] of list) {
        if (!rows.has(id)) {
          rows.set(id, r);
          pageOf.set(id, n);
        }
      }
    };
    try {
      const param = await detectParam();

      // Page 1 – with 200 per page if the site accepts it (tested once, then remembered)
      let size = multi.bigPages === false ? 0 : BIG_PAGE;
      const first = await fetchPage(param, 1, size);
      if (!first.length) throw new Error('page 1 came back empty');
      if (size && multi.bigPages === null) {
        multi.bigPages = first.length > siteCount;
        GM_setValue('ragc_big_pages_v2', multi.bigPages);
        if (!multi.bigPages) size = 0;
      }
      add(first, 1);
      const per = Math.max(1, first.length);
      multi.pages = total ? Math.max(1, Math.ceil(total / per)) : 0;
      multi.done = 1;
      updateStatus();

      // Remaining pages, one at a time with a pause in between – until the list runs out
      // (also when the total couldn't be read from the page)
      const MAX_PAGES = 500;
      for (let n = 2; n <= (multi.pages || MAX_PAGES); n++) {
        await sleep(REQUEST_GAP_MS);
        const list = await fetchPage(param, n, size);
        if (!list.length) break;
        const before = rows.size;
        add(list, n);
        multi.done = n;
        updateStatus();
        if (rows.size === before) break; // site repeated the last page: we're past the end
        if (!multi.pages && list.length < per) break; // a short page is the last one
      }
      if (!rows.size) throw new Error('no rows');

      const changed =
        !silent ||
        rows.size !== multi.rows.size ||
        [...rows].some(([id, r]) => multi.rows.get(id)?.outerHTML !== r.outerHTML);
      multi.rows = rows;
      multi.pageOf = pageOf;
      multi.fetchSize = size;
      writeCacheEntry(base, {
        at: Date.now(),
        total,
        fetchSize: size,
        rows: [...rows].map(([id, r]) => [id, pageOf.get(id) || 1, r.outerHTML]),
      });
      document.documentElement.classList.add('ragc-allpages');
      document.documentElement.classList.remove('ragc-pagefail');
      multi.loading = false;
      updateStatus();
      if (changed && !dragging) renderAll();
    } catch (e) {
      console.warn('[RA Categories] Could not load all pages:', e);
      multi.loading = false;
      updateStatus();
      if (silent) return; // keep showing the cached pages
      multi.error = 'Only this page could be loaded';
      multi.rows.clear();
      multi.pageOf.clear();
      document.documentElement.classList.remove('ragc-allpages');
      document.documentElement.classList.add('ragc-pagefail');
      toast('Could not load the other pages – showing this page only');
      if (!dragging) renderAll();
    }
  }

  function updateStatus() {
    const pr = bar?.querySelector('.ragc-progress');
    if (!pr) return;
    const busy = multi.loading && !multi.silent;
    pr.classList.toggle('ragc-active', busy);
    const frac = multi.pages ? multi.done / multi.pages : 1 - 1 / (1 + multi.done / 3); // unknown total: creep towards 100 %
    pr.style.width = busy ? `${Math.max(5, 100 * frac)}%` : '0';
    pr.title = busy ? `Loading all pages… ${multi.done}/${multi.pages || '?'}` : '';
  }

  // Hide the site's own pager + "Rows per page" in the custom view.
  // Each is hidden as the largest block around it that holds neither the table nor the toolbar.
  function markSitePager() {
    const table = getTable();
    const main = document.querySelector('main');
    if (!table || !main) return;
    const search = document.getElementById('search-field');
    const blocked = n => n.contains(table) || (search && n.contains(search)) || (bar && n.contains(bar));
    const hideBlock = start => {
      if (!start || start.closest('[data-ragc-sitepager]')) return;
      let n = start;
      while (n.parentElement && n.parentElement !== main && !blocked(n.parentElement)) n = n.parentElement;
      if (!blocked(n)) n.setAttribute('data-ragc-sitepager', '');
    };
    hideBlock(main.querySelector('nav[aria-label="pagination"]'));
    // Plain element search (a TreeWalker with a filter object fails in Firefox userscript sandboxes)
    const label = [...main.querySelectorAll('*')].find(e =>
      [...e.childNodes].some(n => n.nodeType === 3 && /rows\s+per\s+page/i.test(n.nodeValue))
    );
    if (label) hideBlock(label);
  }

  // Removing a game that isn't on the site's current page: open its page, then click the real ×.
  async function removeOffPage(id) {
    const n = multi.pageOf.get(id);
    if (!n || !multi.param) return;
    const title = multi.rows.get(id)?.querySelector('a[href*="/game/"] img')?.alt || 'this game';
    const ok = await modal({
      title: 'Remove from Want to Play?',
      message: `"${title}" is on page ${n} of the list, so the page will reload once to remove it.`,
      okText: 'Remove',
      danger: true,
    });
    if (!ok) return;
    sessionStorage.setItem(PENDING_REMOVE, JSON.stringify({ id, at: Date.now() }));
    const u = new URL(location.href);
    for (const k of paramNames(u)) if (/^page(\[number\])?$/.test(k)) u.searchParams.delete(k);
    u.searchParams.set(multi.param, String(n));
    if (multi.fetchSize) u.searchParams.set(SIZE_PARAM, String(multi.fetchSize));
    location.href = u.toString();
  }

  function handlePendingRemove() {
    const raw = sessionStorage.getItem(PENDING_REMOVE);
    if (!raw) return;
    let p;
    try {
      p = JSON.parse(raw);
    } catch {
      sessionStorage.removeItem(PENDING_REMOVE);
      return;
    }
    if (Date.now() - p.at > 20000) {
      sessionStorage.removeItem(PENDING_REMOVE);
      toast('Could not find the game on that page – switch Custom order off to remove it');
      return;
    }
    const btn = findSiteRow(p.id)?.querySelector('button[aria-label^="Remove"]');
    if (btn) {
      sessionStorage.removeItem(PENDING_REMOVE);
      forgetGame(p.id);
      btn.click();
    }
  }

  // ───────────────────────── Table rendering ─────────────────────────
  let rowSortables = [];
  let catSortable = null;
  const view = { page: 0, pages: 1 };
  let pager = null;

  // Same page size as the site; one single page when the list fits on one.
  function perPage() {
    return state.viewMode === 'pages' ? state.pageSize : Infinity;
  }

  // Split the categories into pages by game count. A category that doesn't fit
  // continues on the next page.
  function layoutPages(byId) {
    const per = perPage();
    const pages = [[]];
    let count = 0;
    const newPage = () => {
      pages.push([]);
      count = 0;
    };
    for (const cat of state.categories) {
      if (cat.hidden) continue; // turned off: not in the list at all
      const ids = cat.games.filter(id => byId.has(id));
      const shown = cat.collapsed ? [] : ids;
      if (!shown.length) {
        if (count >= per) newPage();
        pages[pages.length - 1].push({ cat, ids: [], total: ids.length, continued: false, more: 0 });
        continue;
      }
      let i = 0;
      while (i < shown.length) {
        if (count >= per) newPage();
        const take = Math.min(per - count, shown.length - i);
        pages[pages.length - 1].push({
          cat,
          ids: shown.slice(i, i + take),
          total: ids.length,
          continued: i > 0,
          more: shown.length - i - take,
        });
        count += take;
        i += take;
      }
    }
    return pages;
  }

  function pageOfCat(catId) {
    const byId = new Map([...presentIds].map(id => [id, true]));
    return Math.max(0, layoutPages(byId).findIndex(p => p.some(seg => seg.cat.id === catId)));
  }

  function goToPage(n) {
    view.page = Math.max(0, Math.min(view.pages - 1, n));
    renderAll();
    getTable()?.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderPager(table) {
    const wrap = table.parentElement;
    if (!wrap) return;
    if (!pager) pager = el('div', 'ragc-pager');
    if (pager.previousElementSibling !== wrap) wrap.after(pager);
    pager.replaceChildren();
    const show = state.viewMode === 'pages' && view.pages > 1;
    pager.style.display = show ? '' : 'none';
    if (!show) return;

    const base = site.pageBtn || 'btn-base btn-base--default btn-base--size-sm';
    const mk = (content, n, { disabled = false, current = false, title = '' } = {}) => {
      const b = el('button', base + ' ragc-pg' + (current ? ' ragc-pg-current' : ''));
      b.type = 'button';
      b.title = title;
      b.disabled = disabled;
      if (current) b.setAttribute('aria-current', 'page');
      b.append(typeof content === 'string' ? document.createTextNode(content) : content);
      if (!disabled && !current) b.addEventListener('click', () => goToPage(n));
      return b;
    };
    const last = view.pages - 1;
    pager.append(
      mk('«', 0, { disabled: view.page === 0, title: 'First page' }),
      mk('‹', view.page - 1, { disabled: view.page === 0, title: 'Previous page' })
    );
    // 1 … 4 5 [6] 7 8 … 12
    const nums = new Set([0, last]);
    for (let i = view.page - 2; i <= view.page + 2; i++) if (i >= 0 && i <= last) nums.add(i);
    let prev = -1;
    for (const i of [...nums].sort((a, b) => a - b)) {
      if (i - prev > 1) pager.append(el('span', 'ragc-pg-gap', '…'));
      pager.append(mk(String(i + 1), i, { current: i === view.page, title: `Page ${i + 1}` }));
      prev = i;
    }
    pager.append(
      mk('›', view.page + 1, { disabled: view.page >= last, title: 'Next page' }),
      mk('»', last, { disabled: view.page >= last, title: 'Last page' })
    );
  }



  let rowBorderClass = '';
  let introDone = false;
  function intro(...els) {
    if (introDone) return;
    introDone = true;
    for (const e of els) e?.classList.add('ragc-intro');
    setTimeout(() => els.forEach(e => e?.classList.remove('ragc-intro')), 400);
  }

  function renderTable(table) {
    rowSortables.forEach(s => s.destroy());
    rowSortables = [];
    if (catSortable) {
      catSortable.destroy();
      catSortable = null;
    }
    table.querySelectorAll(':scope > tbody.ragc-cat').forEach(b => b.remove());

    const siteBody = getSiteBody(table);
    const byId = new Map();
    if (siteBody) {
      for (const tr of siteBody.rows) {
        const id = gameIdOf(tr);
        if (id) byId.set(id, tr);
      }
    }
    for (const [id, tr] of multi.rows) if (!byId.has(id)) byId.set(id, tr);
    presentIds = new Set(byId.keys());

    let changed = false;
    for (const id of byId.keys()) {
      if (!catOfGame(id)) {
        getCat(UNCAT).games.push(id);
        changed = true;
      }
    }
    if (changed) save();

    const cols = table.tHead?.rows[0]?.cells.length || 1;

    const pages = layoutPages(byId);
    view.pages = pages.length;
    view.page = Math.max(0, Math.min(view.page, view.pages - 1));

    for (const seg of pages[view.page]) {
      const cat = seg.cat;
      const tb = el('tbody', 'ragc-cat' + (cat.collapsed ? ' ragc-collapsed' : ''));
      tb.dataset.cat = cat.id;
      if (cat.src) tb.dataset.src = cat.src;
      tb.addEventListener('dragstart', e => e.preventDefault()); // no native link/image dragging
      const ids = seg.ids;

      const head = tb.insertRow();
      head.className = 'ragc-head do-not-highlight';
      const td = head.insertCell();
      td.colSpan = cols;
      td.title = 'Click to collapse · long-press and drag to reorder';
      const copyIds = cat.shadows.filter(id => byId.has(id) && !cat.games.includes(id));
      const inner = el('div', 'ragc-head-inner');
      inner.append(
        el('span', 'ragc-grip', '⠿'),
        el('span', 'ragc-caret', '▾'),
        el('span', 'ragc-catname', cat.name),
        ...(cat.src ? [el('span', 'ragc-kind', KIND_PILL[cat.src])] : []),
        el('span', badgeClass(), String(seg.total + copyIds.length))
      );
      if (seg.continued) inner.append(el('span', 'ragc-cont', '(continued)'));
      if (copyIds.length) {
        const c = el('span', 'ragc-copies', `incl. ${copyIds.length} cop${copyIds.length === 1 ? 'y' : 'ies'}`);
        c.title = 'Games whose main category is another genre, shown here as a faded copy';
        inner.append(c);
      }
      if (cat.id !== UNCAT) {
        // Same button + icon classes as the site's "Remove from Want to Play Games" ×
        const del = el(
          'button',
          'btn-base btn-base--ghost btn-base--size-default group flex h-8 w-8 p-0 text-link ragc-cat-del'
        );
        del.type = 'button';
        del.title = 'Delete category';
        del.setAttribute('aria-label', 'Delete category');
        const x = svg(ICON_X);
        x.setAttribute('class', 'h-4 w-4 text-red-500 group-hover:text-neutral-50');
        del.append(x);
        del.addEventListener('click', e => {
          e.preventDefault();
          e.stopPropagation(); // don't collapse the category
          deleteCats([cat.id]);
        });
        inner.append(el('span', 'ragc-spacer'), del);
      }
      td.append(inner);
      td.addEventListener('click', () => {
        const c = getCat(cat.id);
        if (!c) return;
        c.collapsed = !c.collapsed;
        save();
        renderAll();
      });

      if (!cat.collapsed) {
        for (const id of ids) tb.appendChild(cloneRow(byId.get(id), id));
        // Copies go at the end of the category (on its last page); they don't count towards the page size
        if (!seg.more) for (const sid of copyIds) tb.appendChild(shadowRow(byId.get(sid), sid, cat));
        if (seg.more) {
          const more = tb.insertRow();
          more.className = 'ragc-more do-not-highlight';
          const mtd = more.insertCell();
          mtd.colSpan = cols;
          mtd.textContent = `↓ ${seg.more} more on the next page`;
          wrapCells(more);
        }
        // Always present, only shown when the category has no games – also while dragging,
        // so a category that just lost its last game keeps its height.
        if (!seg.more && !seg.continued) {
          const empty = tb.insertRow();
          empty.className = (rowBorderClass || '') + ' ragc-empty do-not-highlight';
          const etd = empty.insertCell();
          etd.colSpan = cols;
          etd.textContent = 'Drag games here';
          wrapCells(empty);
        }
      }
      table.appendChild(tb);
      if (!rowBorderClass && ids.length) {
        rowBorderClass = (byId.get(ids[0]).className || '').split(/\s+/).filter(c => /border/.test(c)).join(' ');
      }

      rowSortables.push(
        Sortable.create(tb, {
          ...baseDrag,
          group: 'ragc-games',
          draggable: 'tr.ragc-game',
          fallbackClass: 'ragc-float-hidden',
          fallbackOnBody: true,
          direction: 'vertical', // never let Sortable guess "horizontal" for table rows
          swapThreshold: 1,
          emptyInsertThreshold: 0, // only enter a category when actually over it
          onMove: calmCrossMove,
          ...dragEvents('table', { lift: true, dock: true }),
        })
      );
    }

    catSortable = Sortable.create(table, {
      ...baseDrag,
      group: 'ragc-cats',
      draggable: 'tbody.ragc-cat',
      handle: '.ragc-head',
      filter: '.ragc-cat-del',
      preventOnFilter: false,
      fallbackClass: 'ragc-float-hidden',
      fallbackOnBody: true,
      direction: 'vertical',
      swapThreshold: 1,
      ...dragEvents('table', {
        lift: true,
        // Collapse every category while one is being moved (Discord-style),
        // keeping the grabbed header where it was on screen.
        onChoose: e => {
          const head = e.item.querySelector('.ragc-head');
          measureRows(table);
          table.classList.add('ragc-catdrag');
          if (head) anchorScroll(head, 320);
        },
      }),
    });

    const sample = table.querySelector(':scope > tbody.ragc-cat > tr.ragc-game');
    if (sample) table.style.setProperty('--ragc-row-h', sample.getBoundingClientRect().height + 'px');

    renderPager(table);
    intro(table, bar, pager);
  }

  // After a game jumps into another category the rows below shift; without a short pause the
  // pointer suddenly sits over yet another category and the game hops again (the "twitching").
  let lastCrossMove = 0;
  function calmCrossMove(evt) {
    if (evt.to === evt.dragged.parentNode) return true;
    const now = performance.now();
    if (now - lastCrossMove < 180) return false;
    if (lastPt) {
      const r = evt.to.getBoundingClientRect();
      if (lastPt.y < r.top + 2 || lastPt.y > r.bottom - 2) return false; // pointer not really inside yet
    }
    lastCrossMove = now;
    return true;
  }

  function wrapCells(tr) {
    for (const td of tr.cells) {
      const w = el('div', 'ragc-cellwrap');
      w.append(...td.childNodes);
      td.append(w);
    }
  }

  function cloneRow(src, id) {
    const clone = src.cloneNode(true);
    clone.classList.add('ragc-game');
    clone.dataset.id = id;
    clone.querySelectorAll('a, img').forEach(n => n.setAttribute('draggable', 'false'));

    const grip = el('span', 'ragc-grip', '⠿');
    const firstDiv = clone.cells[0]?.firstElementChild;
    if (firstDiv) {
      firstDiv.classList.add('ragc-firstcell');
      firstDiv.prepend(grip);
    } else clone.cells[0]?.prepend(grip);
    wrapCells(clone);

    // The copied "×" has no React handler – forward the click to the real (hidden) row.
    const rm = clone.querySelector('button[aria-label^="Remove"]');
    if (rm) {
      rm.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        const real = findSiteRow(id)?.querySelector('button[aria-label^="Remove"]');
        if (real) {
          forgetGame(id);
          real.click();
        } else removeOffPage(id);
      });
    }
    return clone;
  }

  // A faded copy of a game whose main category is elsewhere. Not draggable.
  function shadowRow(src, id, cat) {
    const clone = src.cloneNode(true);
    clone.classList.add('ragc-shadow');
    clone.dataset.id = id;
    clone.querySelectorAll('a, img').forEach(n => n.setAttribute('draggable', 'false'));
    const main = catOfGame(id);
    const mainName = main ? main.name : '?';

    const tag = el('span', 'ragc-shadow-tag', 'copy');
    tag.title = `Copy – this game's main category is "${mainName}".\nClick to make "${cat.name}" its main category instead.`;
    tag.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      promoteShadow(id, cat.id);
    });
    const firstDiv = clone.cells[0]?.firstElementChild;
    const spacer = el('span', 'ragc-grip ragc-grip-spacer', '⠿');
    if (firstDiv) {
      firstDiv.classList.add('ragc-firstcell');
      firstDiv.prepend(spacer, tag);
    } else clone.cells[0]?.prepend(spacer, tag);
    wrapCells(clone);

    // The × on a copy only removes the copy – the game stays on the list and in its main category.
    const rm = clone.querySelector('button[aria-label^="Remove"]');
    if (rm) {
      rm.title = `Remove this copy (the game stays in "${mainName}")`;
      rm.setAttribute('aria-label', 'Remove copy');
      rm.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        removeShadow(id, cat.id);
      });
    }
    return clone;
  }

  function promoteShadow(id, catId) {
    const cat = getCat(catId);
    const src = catOfGame(id);
    if (!cat || !src || src === cat) return;
    src.games = src.games.filter(g => g !== id);
    if (src.id !== UNCAT) src.shadows.push(id); // the old main category keeps a copy
    cat.shadows = cat.shadows.filter(g => g !== id);
    cat.games.push(id);
    save();
    renderAll();
    toast(`"${cat.name}" is now the main category`);
  }

  function removeShadow(id, catId) {
    const cat = getCat(catId);
    if (!cat) return;
    cat.shadows = cat.shadows.filter(g => g !== id);
    save();
    renderAll();
  }

  // ───────────────────────── Views ─────────────────────────
  function viewPicker() {
    const box = el('div', 'ragc-viewbox');
    const sel = el('select', (site.input || 'ragc-input-fallback') + ' ragc-size ragc-viewsel');
    sel.title = 'Switch view – every view has its own categories';
    for (const v of state.views) {
      const o = el('option', null, v.name);
      o.value = v.id;
      o.selected = v.id === state.activeView;
      sel.append(o);
    }
    const sep = el('option', null, '──────────');
    sep.disabled = true;
    const add = el('option', null, '+ New empty view…');
    add.value = '__new';
    sel.append(sep, add);
    sel.addEventListener('change', () => {
      const id = sel.value;
      sel.value = state.activeView;
      if (id === '__new') newView();
      else switchView(id);
    });
    box.append(sel, iconBtn(ICON_PENCIL, 'Rename this view', renameView));
    if (state.views.length > 1) box.append(iconBtn(ICON_X, 'Delete this view', deleteView, 'ragc-del'));
    return box;
  }

  function switchView(id) {
    if (id === state.activeView || !state.views.some(v => v.id === id)) return;
    save(); // writes the current view back first
    state.activeView = id;
    state.categories = activeVw().categories;
    view.page = 0;
    save();
    if (!state.customMode) setMode(true);
    renderAll();
  }

  function addView(name, kind = 'custom') {
    const v = { id: newId(), name, kind, categories: normalizeCats([]) };
    state.views.push(v);
    return v;
  }

  async function newView() {
    const name = (
      (await modal({
        title: 'New view',
        message: 'A view is a separate set of categories. Switch between views any time – they never affect each other.',
        input: '',
        okText: 'Create',
      })) || ''
    ).trim();
    if (!name) return;
    switchView(addView(name).id);
  }

  async function renameView() {
    const v = activeVw();
    const name = ((await modal({ title: 'Rename view', input: v.name, okText: 'Save' })) || '').trim();
    if (!name || !state.views.includes(v)) return;
    v.name = name;
    save();
    renderBar();
  }

  async function deleteView() {
    if (state.views.length < 2) return;
    const v = activeVw();
    const ok = await modal({
      title: 'Delete view?',
      message: `Delete the view "${v.name}" and its categories?\nYour games stay on your Want to Play list, and your other views are not touched.`,
      okText: 'Delete',
      danger: true,
    });
    if (!ok || !state.views.includes(v) || state.views.length < 2) return;
    state.views = state.views.filter(x => x !== v);
    state.activeView = state.views[0].id;
    state.categories = activeVw().categories;
    view.page = 0;
    save();
    renderAll();
    toast(`View "${v.name}" deleted`);
  }

  // ───────────────────────── Auto-sort (genre / hub) ─────────────────────────
  // Everything comes from each game's own page (/game/<id>): its free-text "Genre" field and the
  // hubs it is in ("[Series - …]", "[Genre - …]", "[Developer - …]" …). Results are remembered,
  // so each game page is read only once.
  const PAGEINFO_KEY = 'ragc_genre_cache_v1';
  const FETCH_GAP_MS = 350; // pause between requests, one request at a time
  const pageInfo = (() => {
    const c = GM_getValue(PAGEINFO_KEY, null);
    return c && typeof c === 'object' ? c : {};
  })();
  const savePageInfo = () => GM_setValue(PAGEINFO_KEY, pageInfo);

  const HUB_TITLE_RE = /^\[\s*(.+?)\s*\]$/; // hubs are titled "[Type - Name]"
  const cleanGenre = g => String(g).replace(/^[\s[]+|[\s\]]+$/g, '').replace(/\s+/g, ' ');
  const splitGenreField = v => String(v).split(/\s*[,;|]\s*|\s+\/\s+/).map(cleanGenre).filter(Boolean);
  const uniqCI = list => {
    const seen = new Set();
    return list.filter(g => {
      const k = g.toLowerCase();
      return g && !seen.has(k) && seen.add(k);
    });
  };

  // Which hub kinds the game page shows in its "Genre" and "Misc." lines (fallback when the panel can't be read)
  const isGenreType = t => /^(sub)?genres?$/i.test(t);
  const isMiscType = t => /^(misc\.?|difficulty)$/i.test(t);
  const panelRow = (info, re) => {
    const key = Object.keys(info.p || {}).find(k => re.test(k));
    return key ? info.p[key] : [];
  };

  // "Series - Sonic the Hedgehog" → { type: 'Series', name: 'Sonic the Hedgehog' }
  function hubParts(title) {
    const m = title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    return m ? { type: m[1].trim(), name: m[2].trim() } : { type: 'Other', name: title };
  }

  function readGamePage(doc) {
    let field = [];
    const listed = []; // "[…]" titles inside a hubs list of the page data
    const loose = []; // any other "[…]" title in the page data
    const take = (arr, t) => {
      const m = String(t || '').trim().match(HUB_TITLE_RE);
      if (m) arr.push(m[1].replace(/\s+/g, ' '));
    };

    // 1) The page data the site sends along with the HTML (Inertia "data-page" JSON)
    for (const n of doc.querySelectorAll('[data-page]')) {
      let raw = n.getAttribute('data-page') || '';
      if (raw.trim()[0] !== '{') raw = n.textContent || '';
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        continue;
      }
      const props = data?.props || data;
      const direct = props?.game?.genre ?? props?.backingGame?.genre;
      if (typeof direct === 'string' && direct.trim()) field = splitGenreField(direct);
      // Breadth-first, so the game's own fields win over anything nested deeper
      const queue = [[props, false]];
      let guard = 0;
      while (queue.length && guard++ < 50000) {
        const [o, inHubs] = queue.shift();
        if (!o || typeof o !== 'object') continue;
        for (const [k, v] of Object.entries(o)) {
          if (typeof v === 'string') {
            if (!field.length && /^genre$/i.test(k) && v.trim()) field = splitGenreField(v);
            else if (/^(title|name)$/i.test(k)) take(inHubs ? listed : loose, v);
          } else if (v && typeof v === 'object') queue.push([v, inHubs || /hub/i.test(k)]);
        }
      }
    }

    // 2) Fallback: the visible page – a "Genre" label next to its value, and hub links
    if (!field.length) {
      for (const lab of doc.querySelectorAll('td, th, dt, span, div, p, b, strong, label')) {
        if (lab.children.length || !/^genres?:?$/i.test(lab.textContent.trim())) continue;
        let val = lab.nextElementSibling?.textContent?.trim();
        if (!val) val = (lab.parentElement?.textContent || '').replace(lab.textContent, '').trim();
        if (val && val.length < 120) {
          field = splitGenreField(val);
          break;
        }
      }
    }
    let hubs = listed.length ? listed : loose;
    if (!hubs.length) for (const a of doc.querySelectorAll('a[href*="/hub/"], a[href*="/game/"]')) take(hubs, a.textContent);
    hubs = uniqCI(hubs);
    const genreHubs = hubs.map(hubParts).filter(p => isGenreType(p.type)).map(p => cleanGenre(p.name));

    // 3) The info panel ("Genre", "Misc.", "Perspective" …): label → hub names, as the page shows them
    const panel = {};
    for (const a of doc.querySelectorAll('a[href*="/hub/"]')) {
      const tr = a.closest('tr');
      const row = tr || a.parentElement?.parentElement;
      const labelEl = tr ? tr.querySelector('td, th') : [...(row?.children || [])].find(c => c.matches('td, th, dt'));
      if (!labelEl || labelEl.contains(a)) continue; // not inside a "Label | links" line
      const label = labelEl.textContent.trim().replace(/:$/, '');
      const name = a.textContent.trim().replace(/\s+/g, ' ');
      if (!label || !name || label.length > 40) continue;
      (panel[label] = panel[label] || []).push(name);
    }
    for (const k of Object.keys(panel)) panel[k] = uniqCI(panel[k]);

    return { v: 2, f: uniqCI(field), h: uniqCI(genreHubs), a: hubs, p: panel };
  }

  // Pages read before v1.9 only know the genres, not every hub
  const needsFetch = (id, kind, force) => force || !pageInfo[id] || pageInfo[id].v !== 2;

  async function fetchPageInfo(id) {
    let res;
    for (let attempt = 0; ; attempt++) {
      res = await httpGet(`/game/${encodeURIComponent(id)}`, r => r.ok || r.status === 404 || r.status === 429);
      if (res.status !== 429 || attempt >= 3) break;
      await sleep(4000 * (attempt + 1)); // the site asked us to slow down
    }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const doc = new DOMParser().parseFromString(res.text, 'text/html');
    const info = { ...readGamePage(doc), at: Date.now() };
    pageInfo[id] = info;
    return info;
  }

  // Preferred genre source first, the other one if the game has nothing there
  function pickGenres(info, source) {
    const line = panelRow(info, /^genres?$/i);
    const shown = line.length ? line : info.h || [];
    const [a, b] = source === 'field' ? [info.f, shown] : [shown, info.f];
    return (a && a.length ? a : b) || [];
  }

  function categoryNamed(name, created, kind) {
    const key = name.toLowerCase();
    const same = c => c.id !== UNCAT && c.name.trim().toLowerCase() === key;
    // A genre "Puzzle" and a hub "Puzzle" stay separate; your own categories with that name are reused
    let cat = state.categories.find(c => same(c) && c.src === kind);
    if (!cat) {
      // A category with that name but no kind (e.g. made by an older version): adopt it for this kind
      cat = state.categories.find(c => same(c) && !c.src);
      if (cat) cat.src = kind;
    }
    if (!cat) {
      cat = { id: newId(), name, collapsed: false, games: [], shadows: [], src: kind };
      const idx = state.categories.findIndex(c => c.id === UNCAT);
      state.categories.splice(idx < 0 ? state.categories.length : idx, 0, cat);
      created.push(cat);
    }
    return cat;
  }

  // Small form building blocks shared by Settings and Auto-sort
  const hintEl = text => el('div', 'ragc-hint', text || '');

  function formRow(label, controls, hint, { col = false } = {}) {
    const r = el('div', 'ragc-row');
    r.append(el('div', 'ragc-row-label', label));
    const line = el('div', 'ragc-row-line' + (col ? ' ragc-col' : ''));
    line.append(...controls);
    r.append(line);
    if (hint) r.append(typeof hint === 'string' ? hintEl(hint) : hint);
    return r;
  }

  // One-of-several buttons. options: [value, label, explanation shown in `hint`]
  function segmented(options, value, onPick, hint) {
    const seg = el('div', 'ragc-seg');
    const show = v => {
      for (const b of seg.children) b.classList.toggle('ragc-sel', b.dataset.v === v);
      if (hint) hint.textContent = options.find(o => o[0] === v)?.[2] || '';
    };
    for (const [v, label] of options) {
      const b = el('button', null, label);
      b.type = 'button';
      b.dataset.v = v;
      b.addEventListener('click', () => {
        show(v);
        onPick(v);
      });
      seg.append(b);
    }
    show(value);
    return seg;
  }

  function linkBtn(label, onClick) {
    const b = el('button', 'ragc-linkbtn', label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  function checkbox(label, checked, onChange) {
    const l = el('label', 'ragc-check');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = checked;
    cb.addEventListener('change', () => onChange(cb.checked));
    l.append(cb, el('span', null, label));
    return l;
  }

  function sizeSelect(values, value, onPick) {
    const sel = el('select', (site.input || 'ragc-input-fallback') + ' ragc-size');
    for (const v of values) {
      const o = el('option', null, String(v));
      o.value = String(v);
      o.selected = v === value;
      sel.append(o);
    }
    sel.addEventListener('change', () => onPick(Number(sel.value)));
    return sel;
  }

  function progressPanel(onCancel) {
    const p = el('div', 'ragc-toast ragc-prog-panel');
    if (site.panelBg) p.style.backgroundColor = site.panelBg;
    const txt = el('div');
    const track = el('div', 'ragc-prog-track');
    const fill = el('div', 'ragc-prog-fill');
    track.append(fill);
    const stop = el('button', 'btn-base btn-base--ghost btn-base--size-sm', 'Cancel');
    stop.type = 'button';
    stop.addEventListener('click', () => {
      stop.disabled = true;
      stop.textContent = 'Stopping…';
      onCancel();
    });
    p.append(txt, track, stop);
    document.body.append(p);
    return {
      set(text, frac) {
        txt.textContent = text;
        fill.style.width = Math.round(frac * 100) + '%';
      },
      close: () => p.remove(),
    };
  }


  // The "Misc." line of a game page comes from "[Misc. - …]" hubs. Map(gameId → names, biggest first)
  function miscNames(found) {
    const size = new Map();
    const per = new Map();
    for (const [id, info] of found) {
      const line = panelRow(info, /^misc\.?$/i);
      const list = line.length
        ? [...line]
        : uniqCI((info.a || []).map(hubParts).filter(p => isMiscType(p.type)).map(p => p.name));
      per.set(id, list);
      for (const n of list) size.set(n, (size.get(n) || 0) + 1);
    }
    for (const list of per.values()) list.sort((a, b) => size.get(b) - size.get(a) || a.localeCompare(b));
    return per;
  }

  // After reading: pick which kinds of hubs become categories. Returns Map(gameId → [category names]),
  // or null when closed. `skip(type)` leaves out kinds that are already sorted by on their own.
  async function pickHubs(found, skip) {
    const types = new Map(); // type → Map(hub name → Set(gameIds))
    const skipped = new Set();
    for (const [id, info] of found) {
      for (const t of info.a || []) {
        const { type, name } = hubParts(t);
        if (skip(type, name, info)) {
          skipped.add(type);
          continue;
        }
        if (!types.has(type)) types.set(type, new Map());
        const hubs = types.get(type);
        if (!hubs.has(name)) hubs.set(name, new Set());
        hubs.get(name).add(id);
      }
    }
    if (!types.size) return new Map();

    const gameCount = sets => {
      const g = new Set();
      for (const set of sets) set.forEach(x => g.add(x));
      return g.size;
    };
    const order = [...types.keys()].sort(
      (a, b) => gameCount(types.get(b).values()) - gameCount(types.get(a).values()) || a.localeCompare(b)
    );
    const picked = new Set(state.hubTypes.filter(t => types.has(t)));
    if (!picked.size && types.has('Series')) picked.add('Series');
    let minSize = state.hubMin;

    // What the current choice would produce
    const plan = () => {
      const multiType = picked.size > 1;
      const size = new Map(); // category name → games
      const perGame = new Map(); // gameId → [category names]
      for (const type of picked) {
        for (const [name, set] of types.get(type)) {
          if (set.size < minSize) continue;
          const label = multiType ? `${name} (${type})` : name;
          size.set(label, set.size);
          for (const id of set) {
            if (!perGame.has(id)) perGame.set(id, []);
            perGame.get(id).push(label);
          }
        }
      }
      const assign = new Map();
      for (const id of found.keys()) {
        assign.set(id, (perGame.get(id) || []).sort((a, b) => size.get(b) - size.get(a) || a.localeCompare(b)));
      }
      return { assign, cats: size.size, placed: perGame.size };
    };

    const rows = [];
    let previewEl = null;
    const refresh = () => {
      for (const r of rows) r();
      const p = plan();
      previewEl.textContent = picked.size
        ? `→ ${p.cats} categor${p.cats === 1 ? 'y' : 'ies'} · ${p.placed} of ${found.size} games get one`
        : 'Tick at least one kind of hub.';
    };

    const ok = await modal({
      title: 'Which hubs?',
      message: 'These are all the kinds of hubs your games are in. Tick the ones that should become categories.',
      okText: 'Sort',
      body: () => {
        const box = el('div', 'ragc-form ragc-wide');
        box.style.gap = '12px';
        const tools = el('div', 'ragc-hubtools');
        tools.append(
          linkBtn('Select all', () => {
            order.forEach(t => picked.add(t));
            refresh();
          }),
          el('span', 'ragc-hint', '·'),
          linkBtn('Select none', () => {
            picked.clear();
            refresh();
          })
        );
        if (skipped.size)
          tools.append(el('span', 'ragc-spacer'), el('span', 'ragc-hint', `${[...skipped].join(', ')}: sorted on their own`));

        const list = el('div', 'ragc-hubtypes');
        for (const type of order) {
          const hubs = types.get(type);
          const row = el('label', 'ragc-hubrow');
          const cb = el('input');
          cb.type = 'checkbox';
          cb.addEventListener('change', () => {
            if (cb.checked) picked.add(type);
            else picked.delete(type);
            refresh();
          });
          const examples = [...hubs].sort((a, b) => b[1].size - a[1].size).map(([n]) => n);
          const mid = el('div');
          mid.append(
            el('div', 'ragc-hubname', type),
            el('div', 'ragc-hubex', examples.slice(0, 4).join(', ') + (examples.length > 4 ? ', …' : ''))
          );
          mid.lastChild.title = examples.join(', ');
          const count = el('span', 'ragc-hint');
          row.append(cb, mid, count);
          rows.push(() => {
            cb.checked = picked.has(type);
            row.classList.toggle('ragc-picked-row', cb.checked);
            const big = [...hubs.values()].filter(set => set.size >= minSize);
            const g = gameCount(big);
            count.textContent = `${big.length} hub${big.length === 1 ? '' : 's'} · ${g} game${g === 1 ? '' : 's'}`;
            row.style.opacity = big.length ? '' : '.45';
          });
          list.append(row);
        }

        const min = el('label', 'ragc-inline');
        min.append(
          el('span', null, 'Skip hubs with fewer than'),
          sizeSelect([1, 2, 3, 5, 10], minSize, v => {
            minSize = v;
            refresh();
          }),
          el('span', null, 'of your games')
        );
        previewEl = el('div', 'ragc-preview');
        box.append(
          tools,
          list,
          min,
          previewEl,
          hintEl('A game\'s real entry goes to its biggest hub. With several kinds ticked, names get the kind added, e.g. "Sega (Developer)".')
        );
        refresh();
        return box;
      },
    });
    if (!ok) return null;
    state.hubTypes = [...picked];
    state.hubMin = minSize;
    save();
    return plan().assign;
  }

  let autoRunning = false;
  const KINDS = AUTO_KINDS; // display order
  const KIND_NAME = { genre: 'Genres', misc: 'Misc.', hub: 'Hubs' };
  const KIND_WORD = { genre: 'genre', misc: 'Misc. entry', hub: 'hub' };

  // Is this game already sorted for `kind` in these categories?
  // Uncategorized → no · in a category of that kind (real or copy) → yes ·
  // in a category of the other kind → no (it still gets this kind) · in one of your own → yes (stays put)
  function coveredBy(cats, id, kind) {
    const main = cats.find(c => c.games.includes(id));
    if (!main || main.id === UNCAT) return false;
    if (cats.some(c => c.src === kind && (c.games.includes(id) || c.shadows.includes(id)))) return true;
    return !main.src;
  }

  // Put games into `kind` categories of the active view. names: Map(gameId → [category names, main first])
  function applyKind(kind, names, mode, scope, stats) {
    const created = [];
    for (const [id, list] of names) {
      if (!list.length) continue;
      if (scope !== 'all' && coveredBy(state.categories, id, kind)) continue;
      // Drop this kind's old copies of the game (other kinds' copies stay)
      for (const c of state.categories) if (!c.src || c.src === kind) c.shadows = c.shadows.filter(x => x !== id);
      const cur = catOfGame(id);
      // Its real entry is already in another kind's category: this kind only adds copies
      const placedBy = stats.mainBy.get(id);
      const keepMain = (!!placedBy && placedBy !== kind) || (!placedBy && !!cur && !!cur.src && cur.src !== kind);
      if (keepMain && mode === 'primary') {
        stats.kept++;
        continue;
      }
      let main = cur;
      if (!keepMain) {
        main = categoryNamed(list[0], created, kind);
        if (cur !== main) {
          if (cur) cur.games = cur.games.filter(g => g !== id);
          main.games.push(id);
        }
      }
      stats.sorted.add(id);
      if (!keepMain) stats.mainBy.set(id, kind);
      if (mode === 'shadow') {
        for (const n of keepMain ? list : list.slice(1)) {
          const c = categoryNamed(n, created, kind);
          if (c !== main && !c.games.includes(id) && !c.shadows.includes(id)) {
            c.shadows.push(id);
            stats.copies++;
          }
        }
      }
    }
    // New categories A–Z, as a block after the last category of the same kind
    if (created.length) {
      const rest = state.categories.filter(c => !created.includes(c));
      created.sort((a, b) => a.name.localeCompare(b.name));
      let last = -1;
      rest.forEach((c, i) => {
        if (c.src === kind) last = i;
      });
      const idx = last >= 0 ? last + 1 : rest.findIndex(c => c.id === UNCAT);
      rest.splice(idx < 0 ? rest.length : idx, 0, ...created);
      state.categories = rest;
    }
    stats.created += created.length;
  }

  async function openAutoSort() {
    if (autoRunning) return toast('Already sorting…');
    const o = {
      kinds: new Set(state.autoKinds),
      into: state.activeView,
      scope: 'uncat',
      mode: state.genreMulti,
      source: state.genreSource,
      mainFrom: state.autoMain,
      refresh: false,
    };
    const ticked = () => KINDS.filter(k => o.kinds.has(k));
    // Order of applying: the kind that holds the real entry first
    const kinds = () => {
      const k = ticked();
      return k.includes(o.mainFrom) ? [o.mainFrom, ...k.filter(x => x !== o.mainFrom)] : k;
    };
    const defaultName = () => {
      const n = ticked().map(k => KIND_NAME[k]);
      return n.length === 1 ? n[0] : n.slice(0, -1).join(', ') + ' & ' + n[n.length - 1];
    };
    const needsHubs = () => o.kinds.has('hub') || o.kinds.has('misc');
    const targetCats = () => (o.into === '__new' ? null : state.views.find(v => v.id === o.into)?.categories || null);
    const targets = () => {
      const cats = targetCats();
      const ks = ticked();
      return [...presentIds].filter(id => o.scope === 'all' || !cats || ks.some(k => !coveredBy(cats, id, k)));
    };

    let nameInput, nameEdited = false, genreRow, mainRow, mainWrap, mainHint, infoEl;
    let mainKey = '';
    const MAIN_LABEL = { genre: 'Its genre', misc: 'Its Misc. entry', hub: 'Its hub' };
    const update = () => {
      nameInput.style.display = o.into === '__new' ? '' : 'none';
      if (!nameEdited) nameInput.value = defaultName();
      genreRow.style.display = o.kinds.has('genre') ? '' : 'none';
      const ks = ticked();
      mainRow.style.display = ks.length > 1 ? '' : 'none';
      if (!ks.includes(o.mainFrom)) o.mainFrom = ks[0];
      if (ks.join() !== mainKey) {
        mainKey = ks.join();
        const seg = segmented(
          ks.map(k => [k, MAIN_LABEL[k], `Each game sits in its ${KIND_WORD[k]}; the other ticked kinds show it as a copy.`]),
          o.mainFrom,
          v => (o.mainFrom = v),
          mainHint
        );
        for (const b of seg.children) b.dataset.src = b.dataset.v;
        mainWrap.replaceChildren(seg);
      }
      const ids = targets();
      const todo = ids.filter(id => needsFetch(id, needsHubs() ? 'hub' : 'genre', o.refresh)).length;
      const secs = Math.ceil((todo * (FETCH_GAP_MS + 500)) / 1000);
      const eta = secs < 90 ? `${secs} s` : `${Math.ceil(secs / 60)} min`;
      infoEl.textContent =
        (ids.length
          ? `${ids.length} game${ids.length === 1 ? '' : 's'} to sort` +
            (todo ? ` · ${todo} game page${todo === 1 ? '' : 's'} to read first (about ${eta})` : ' · nothing to download')
          : 'Nothing to sort here – everything is already sorted. Choose "Everything" to re-sort.') +
        (multi.loading ? '\nThe other pages of your list are still loading – their games will be skipped for now.' : '');
    };

    const ok = await modal({
      title: 'Auto-sort',
      okText: 'Sort',
      body: () => {
        const form = el('div', 'ragc-form ragc-wide');

        // Sort by: any of Genres / Misc. / Hubs
        const by = el('div', 'ragc-seg');
        for (const key of KINDS) {
          const b = el('button');
          b.type = 'button';
          b.dataset.src = key;
          const sync = () => {
            b.classList.toggle('ragc-sel', o.kinds.has(key));
            b.textContent = (o.kinds.has(key) ? '✓ ' : '') + KIND_NAME[key];
          };
          b.addEventListener('click', () => {
            if (o.kinds.has(key)) {
              if (o.kinds.size === 1) return; // keep at least one
              o.kinds.delete(key);
            } else o.kinds.add(key);
            sync();
            update();
          });
          sync();
          by.append(b);
        }

        // Into: any view, or a new one
        const sel = el('select', (site.input || 'ragc-input-fallback') + ' ragc-size ragc-viewsel');
        for (const v of state.views) {
          const opt = el('option', null, v.name + (v.id === state.activeView ? '  (open now)' : ''));
          opt.value = v.id;
          sel.append(opt);
        }
        const nw = el('option', null, '+ New view…');
        nw.value = '__new';
        sel.append(nw);
        sel.value = o.into;
        sel.addEventListener('change', () => {
          o.into = sel.value;
          update();
        });
        nameInput = el('input', (site.input || 'ragc-input-fallback') + ' ragc-size');
        nameInput.type = 'text';
        nameInput.maxLength = 60;
        nameInput.placeholder = 'Name of the new view';
        nameInput.addEventListener('input', () => (nameEdited = true));

        const scopeHint = hintEl();
        const modeHint = hintEl();
        const srcHint = hintEl();
        mainHint = hintEl();
        mainWrap = el('div');

        genreRow = formRow(
          'Genre names from',
          [
            segmented(
              [
                ['hubs', 'Genre line', 'Exactly what the game page lists under "Genre" (its genre and subgenre hubs).'],
                ['field', 'Genre text', 'The game\'s free-text "Genre" field, if it has one. Falls back to the Genre line.'],
              ],
              o.source,
              v => (o.source = v),
              srcHint
            ),
          ],
          srcHint
        );
        mainRow = formRow('With several ticked: the real entry goes to', [mainWrap], mainHint);
        const more = el('details', 'ragc-details');
        const moreBody = el('div', 'ragc-form');
        moreBody.append(
          genreRow,
          mainRow,
          checkbox('Read the game pages again (ignore what was saved)', false, v => {
            o.refresh = v;
            update();
          })
        );
        more.append(el('summary', null, 'More options'), moreBody);

        infoEl = el('p', 'ragc-modal-msg');
        form.append(
          formRow(
            'Sort by',
            [by],
            'Tick one or more. Genres and Misc. are the "Genre" and "Misc." lines on a game\'s page; with Hubs you pick any other kind (series, developer, perspective …) after the pages are read.'
          ),
          formRow('Into', [sel, nameInput], 'Any view works, also your main one – the categories are colour-coded wherever they are.'),
          formRow(
            'Which games',
            [
              segmented(
                [
                  ['uncat', 'Only unsorted', 'Games in Uncategorized, plus games that don\'t have a category of a ticked kind yet. Games in your own categories stay where they are.'],
                  ['all', 'Everything', 'Re-sorts every game in that view – also out of your own categories. You can undo it afterwards.'],
                ],
                o.scope,
                v => {
                  o.scope = v;
                  update();
                },
                scopeHint
              ),
            ],
            scopeHint
          ),
          formRow(
            'Games that fit several categories',
            [
              segmented(
                [
                  ['shadow', 'Show in all of them', 'One real entry, plus a copy in each other matching category. How copies look is set in Settings.'],
                  ['primary', 'Only in one', 'Every game appears exactly once.'],
                ],
                o.mode,
                v => (o.mode = v),
                modeHint
              ),
            ],
            modeHint
          ),
          more,
          infoEl
        );
        update();
        return form;
      },
    });
    if (!ok) return;

    const ks = kinds();
    state.autoKinds = ticked();
    state.autoMain = o.mainFrom;
    state.genreMulti = o.mode;
    state.genreSource = o.source;
    save();
    const newName = nameInput.value.trim() || defaultName();
    const ids = targets();
    if (!ids.length) return toast('Nothing to sort – choose "Everything" to re-sort');

    // 1) Read the game pages (one at a time)
    autoRunning = true;
    let cancelled = false;
    let failed = 0;
    const found = new Map(); // gameId → page info
    const fetchKind = needsHubs() ? 'hub' : 'genre';
    const prog = progressPanel(() => (cancelled = true));
    try {
      for (let i = 0; i < ids.length && !cancelled; i++) {
        prog.set(`Reading game pages… ${i + 1} / ${ids.length}`, i / ids.length);
        const id = ids[i];
        try {
          if (needsFetch(id, fetchKind, o.refresh)) {
            found.set(id, await fetchPageInfo(id));
            if (i % 10 === 9) savePageInfo();
            await sleep(FETCH_GAP_MS);
          } else found.set(id, pageInfo[id]);
        } catch (e) {
          failed++;
          console.warn('[RA Categories] Could not read the page of game', id, e);
        }
      }
    } finally {
      savePageInfo();
      prog.close();
      autoRunning = false;
    }

    // 2) Category names per game and kind (real entry first)
    const names = {};
    if (o.kinds.has('genre')) names.genre = new Map([...found].map(([id, info]) => [id, pickGenres(info, o.source)]));
    if (o.kinds.has('misc')) names.misc = miscNames(found);
    if (o.kinds.has('hub')) {
      const inLine = (info, re, name) => panelRow(info, re).some(n => n.toLowerCase() === name.toLowerCase());
      const skip = (t, name, info) =>
        (o.kinds.has('genre') && (isGenreType(t) || inLine(info, /^genres?$/i, name))) ||
        (o.kinds.has('misc') && (isMiscType(t) || inLine(info, /^misc\.?$/i, name)));
      names.hub = await pickHubs(found, skip);
      if (!names.hub) return; // hub picker closed – nothing changed (the pages read are saved)
    }

    // 3) Apply into the chosen view (snapshot first, for Undo)
    const before = JSON.stringify(serialize());
    let targetId = o.into;
    if (targetId === '__new' || !state.views.some(v => v.id === targetId)) {
      targetId = addView(newName, ks.length === 1 ? ks[0] : 'mixed').id;
    }
    switchView(targetId); // also puts every game of the list into the view (new ones in Uncategorized)
    const stats = { sorted: new Set(), mainBy: new Map(), copies: 0, kept: 0, created: 0 };
    for (const k of ks) applyKind(k, names[k], o.mode, o.scope, stats);
    let none = 0;
    for (const id of found.keys()) if (ks.every(k => !(names[k].get(id) || []).length)) none++;
    save();
    if (!state.customMode) setMode(true);
    renderAll();

    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const what = ks.map(k => KIND_WORD[k]).join(' or ');
    const lines = [];
    if (cancelled) lines.push('Stopped early – only the games read so far were sorted.');
    lines.push(`${plural(stats.sorted.size, 'game', 'games')} sorted in "${activeVw().name}" · ${plural(stats.created, 'new category', 'new categories')}.`);
    if (stats.copies) lines.push(`${plural(stats.copies, 'copy', 'copies')} added for games that fit several categories.`);
    if (stats.kept)
      lines.push(`${stats.kept} time${stats.kept === 1 ? '' : 's'} a game kept the category it already had – choose "Show in all of them" to list it in both.`);
    if (none) lines.push(`${plural(none, 'game has', 'games have')} no matching ${what} and stayed where ${none === 1 ? 'it was' : 'they were'}.`);
    if (failed) lines.push(`${plural(failed, 'game', 'games')} could not be read – try again later.`);
    modal({
      title: 'Auto-sort done',
      message: lines.join('\n'),
      cancelText: null,
      extra: [
        {
          label: 'Undo',
          onClick: (_f, close) => {
            state = normalize(JSON.parse(before));
            view.page = 0;
            save();
            renderAll();
            toast('Auto-sort undone');
            close(null);
          },
        },
      ],
    });
  }

  // Keep games that aren't visible (filtered out, other page, collapsed) at their old position.
  function merge(oldList, visibleNew, isVisible) {
    const leading = [];
    const after = new Map();
    let prev = null;
    for (const id of oldList) {
      if (isVisible(id)) prev = id;
      else if (prev === null) leading.push(id);
      else {
        if (!after.has(prev)) after.set(prev, []);
        after.get(prev).push(id);
      }
    }
    const out = [...leading];
    for (const id of visibleNew) {
      out.push(id);
      if (after.has(id)) {
        out.push(...after.get(id));
        after.delete(id);
      }
    }
    for (const rest of after.values()) out.push(...rest);
    return out;
  }

  function saveFromDom() {
    const table = getTable();
    if (!table) return;
    const bodies = [...table.querySelectorAll(':scope > tbody.ragc-cat')];
    const order = bodies.map(b => b.dataset.cat);
    const inDom = new Set(bodies.flatMap(b => [...b.querySelectorAll('tr.ragc-game')].map(r => r.dataset.id)));

    const onPageIds = new Set(order);
    const newOrder = merge(state.categories.map(c => c.id), order, id => onPageIds.has(id));
    state.categories.sort((a, b) => newOrder.indexOf(a.id) - newOrder.indexOf(b.id));
    for (const tb of bodies) {
      const cat = getCat(tb.dataset.cat);
      if (!cat) continue;
      const domIds = [...tb.querySelectorAll('tr.ragc-game')].map(r => r.dataset.id);
      cat.games = merge(cat.games, domIds, id => inDom.has(id));
    }
    save();
    renderAll();
  }

  function renderAll() {
    applyCopyStyle();
    const t = getTable();
    if (t) {
      lastSig = getSiteBody(t)?.innerHTML ?? '';
      renderTable(t);
    }
    renderBar();
    renderManager();
    mo.takeRecords();
  }

  // ───────────────────────── Main loop ─────────────────────────
  let lastSig = null;
  let timer = null;

  function tick() {
    if (dragging) return;
    if (!onPage()) {
      document.documentElement.classList.remove('ragc-on');
      if (bar?.isConnected) bar.remove();
      closeManager();
      mo.takeRecords();
      return;
    }
    const table = getTable();
    if (!table) return;

    if (document.readyState === 'loading') return; // let the site finish building the page first
    if (!siteReady()) {
      clearTimeout(timer);
      timer = setTimeout(tick, 25);
      return;
    }

    // A helper step that fails (e.g. a browser quirk) must never stop the list from being drawn
    const safe = (name, fn, fallback) => {
      try {
        return fn();
      } catch (e) {
        console.warn(`[RA Categories] ${name} failed:`, e);
        return fallback;
      }
    };
    ensureStyle();
    safe('toolbar', ensureBar);
    document.documentElement.classList.toggle('ragc-on', state.customMode);
    applyCopyStyle();
    safe('hiding the site pager', markSitePager);
    safe('pending remove', handlePendingRemove);
    const pagesChanged = safe('loading other pages', checkPages, false);

    const siteBody = getSiteBody(table);
    const sig = siteBody?.innerHTML ?? '';
    // Redraw when the site rows changed, our rows are gone, or the rows were read before the site had filled them
    const stale = (siteBody?.rows.length || 0) > 0 && presentIds.size === 0;
    if (pagesChanged || sig !== lastSig || stale || !table.querySelector(':scope > tbody.ragc-cat')) {
      lastSig = sig;
      try {
        renderTable(table);
      } catch (e) {
        console.error('[RA Categories] Could not draw the categories:', e);
      }
      safe('toolbar', renderBar);
      safe('category manager', renderManager);
    }
    mo.takeRecords();
  }

  // The site builds the page on the server and then "wakes it up" in the browser (React hydration).
  // Anything inserted before that finishes gets thrown away and redrawn → the double blink.
  // React marks every element it has woken up with a "__reactFiber$…" property, so wait until the
  // places we insert into are marked. Fallback: shortly after the page has fully loaded.
  let ready = false;
  let loadedAt = 0;
  window.addEventListener('load', () => (loadedAt = performance.now()));
  const hasFiber = n => {
    if (!n) return false;
    for (const k in n) if (k.startsWith('__reactFiber$')) return true;
    return false;
  };
  function siteReady() {
    if (ready) return true;
    const table = getTable();
    const tableParent = table?.parentElement?.parentElement;
    const barParent = findFilterRow()?.parentElement;
    if (hasFiber(table) && hasFiber(tableParent) && (!barParent || hasFiber(barParent))) ready = true;
    else if (loadedAt && performance.now() - loadedAt > 400) ready = true;
    else if (document.readyState === 'complete' && !loadedAt) loadedAt = performance.now();
    return ready;
  }

  let firstRender = true;
  function schedule() {
    clearTimeout(timer);
    if (firstRender && document.readyState !== 'loading' && getTable()) {
      firstRender = false;
      tick(); // no delay for the very first render
      return;
    }
    timer = setTimeout(tick, 60);
  }

  const isOurs = n => {
    const e = n.nodeType === 1 ? n : n.parentElement;
    return !!e?.closest('.ragc-cat, .ragc-bar, .ragc-mgr, .ragc-overlay, .ragc-toast, .ragc-pager, .ragc-dock, .ragc-lift, .ragc-frame');
  };

  const mo = new MutationObserver(muts => {
    if (dragging) return;
    if (muts.every(m => isOurs(m.target) || [...m.addedNodes, ...m.removedNodes].some(n => n.classList?.contains('ragc-frame')))) return;
    schedule();
  });
  mo.observe(document, { childList: true, subtree: true, characterData: true });
  document.addEventListener('DOMContentLoaded', schedule);

  // Before anything is drawn: hide the site's rows (and pager) so there's no flash of the old order.
  function early() {
    if (!onPage() || !document.documentElement) return false;
    ensureStyle();
    document.documentElement.classList.toggle('ragc-on', state.customMode);
    applyCopyStyle();
    if (cachedLooksMultiPage()) document.documentElement.classList.add('ragc-allpages');
    return true;
  }
  if (!early() && onPage()) {
    const wait = new MutationObserver(() => {
      if (early()) wait.disconnect();
    });
    wait.observe(document, { childList: true });
  }

  // Picking a sort option from a site column header switches to the site's sorting.
  let lastHeaderClick = 0;
  document.addEventListener(
    'click',
    e => {
      if (!onPage()) return;
      if (e.target.closest('[data-testid^="column-header-"]')) lastHeaderClick = Date.now();
      else if (state.customMode && e.target.closest('[role="menuitem"]') && Date.now() - lastHeaderClick < 15000) {
        setMode(false);
      }
    },
    true
  );

  schedule();
})();
