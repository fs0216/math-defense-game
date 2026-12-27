(function () {
  'use strict';

  const { GRADE_META, TEXTBOOKS, getChapters, getGradeChapters, getUnits } = window.MathCurriculum;
  const { generateQuestions, isCorrect } = window.MathGenerators;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const STORAGE_KEY = 'math-adventure-v1';
  const COLORS = ['#4b9fe0', '#ff8b61', '#54bda0', '#8a78e6', '#ef7394', '#e9a637', '#39a9c5', '#7aae4e'];
  const CHOICE_KEYS = ['A', 'B', 'C', 'D'];

  const defaultStore = () => ({
    settings: { grade: 1, textbook: 'pep', semester: 1, sound: true, freeMode: false },
    progress: {},
    stats: { answered: 0, correct: 0, energy: 0 },
    mistakes: [],
    daily: { date: '', answered: 0, correct: 0, stars: 0, quizzes: 0 },
  });

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultStore();
      const parsed = JSON.parse(raw);
      const base = defaultStore();
      return {
        settings: { ...base.settings, ...(parsed.settings || {}) },
        progress: parsed.progress || {},
        stats: { ...base.stats, ...(parsed.stats || {}) },
        mistakes: Array.isArray(parsed.mistakes) ? parsed.mistakes : [],
        daily: { ...base.daily, ...(parsed.daily || {}) },
      };
    } catch (_) { return defaultStore(); }
  }

  let store = loadStore();
  let quiz = null;
  let answered = false;
  let inputValue = '';
  let soundOn = store.settings.sound !== false;
  let audioCtx = null;
  let pendingChoiceHandler = null;
  let lastResultData = null;
  let interactiveState = null;
  const openUnits = new Set();
  let openUnitsContext = '';

  function saveStore() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch (_) { /* storage may be unavailable */ }
  }

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function ensureDaily() {
    const key = todayKey();
    if (store.daily.date !== key) store.daily = { date: key, answered: 0, correct: 0, stars: 0, quizzes: 0 };
  }

  function escapeHtml(value = '') {
    return String(value).replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
  }

  function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  function toast(message, kind = '') {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = message;
    $('#toastStack').appendChild(el);
    setTimeout(() => el.classList.add('out'), 2500);
    setTimeout(() => el.remove(), 2900);
  }

  function initAudio() {
    if (!soundOn) return null;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return audioCtx;
    } catch (_) { return null; }
  }

  function tone(freq, duration = 0.1, type = 'sine', volume = 0.035, delay = 0) {
    if (!soundOn) return;
    const audio = initAudio(); if (!audio) return;
    const osc = audio.createOscillator(); const gain = audio.createGain(); const start = audio.currentTime + delay;
    osc.type = type; osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start); gain.gain.exponentialRampToValueAtTime(volume, start + 0.01); gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain).connect(audio.destination); osc.start(start); osc.stop(start + duration + 0.03);
  }

  function playCorrect() { tone(523, 0.11, 'sine', 0.04); tone(659, 0.12, 'sine', 0.04, 0.09); tone(784, 0.18, 'sine', 0.045, 0.18); }
  function playWrong() { tone(210, 0.13, 'triangle', 0.035); tone(165, 0.18, 'triangle', 0.03, 0.11); }
  function playClick() { tone(420, 0.05, 'sine', 0.022); }
  function playWin() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'sine', 0.045, i * 0.11)); }

  function totalStars() {
    return Object.values(store.progress).reduce((sum, item) => sum + (item.stars || 0), 0);
  }

  function chapterProgress(id) {
    return store.progress[id] || { stars: 0, best: 0, plays: 0 };
  }

  function renderHome() {
    ensureDaily();
    const { grade, textbook, semester } = store.settings;
    const meta = GRADE_META[grade];
    const book = TEXTBOOKS.find((b) => b.id === textbook) || TEXTBOOKS[0];
    const chapters = getChapters(grade, semester, textbook);
    const units = getUnits(grade, semester, textbook);

    $$('#gradePicker button').forEach((b) => b.classList.toggle('active', Number(b.dataset.grade) === grade));
    $('#heroMotto').textContent = meta.motto;
    $('#mapGradeTitle').textContent = `${meta.label} · ${semester === 1 ? '上册' : '下册'}`;
    $('#semesterSummary').textContent = units ? `${book.label} · ${units.length} 个单元关卡地图` : `${book.label} · 本学期 ${chapters.length} 个知识站点`;
    $('#semesterSubSummary').textContent = units ? '逐课时闯关，完成全部课时后挑战单元 BOSS' : `${meta.label}${semester === 1 ? '上册' : '下册'}重点内容，按顺序闯关或自由选择任意章节`;
    $('#mapBannerIcon').textContent = ['🚀', '🌈', '🧭', '🌟', '🔭', '🏆'][grade - 1];
    $('.map-banner').classList.toggle('has-adventure', Boolean(units));
    $('#catalogBadges').hidden = !units;
    $('#freeModeBtn').hidden = !units;
    $('#freeModeBtn').classList.toggle('active', Boolean(store.settings.freeMode));
    $('#freeModeBtn').textContent = `自由模式：${store.settings.freeMode ? '开' : '关'}`;
    $$('#semesterSwitch button').forEach((b) => b.classList.toggle('active', Number(b.dataset.semester) === semester));
    $('#textbookSelect').innerHTML = TEXTBOOKS.map((b) => `<option value="${b.id}" ${b.id === textbook ? 'selected' : ''}>${b.label}</option>`).join('');

    const completed = chapters.filter((c) => chapterProgress(c.id).stars > 0).length;
    $('#semesterProgressBar').style.width = `${chapters.length ? completed / chapters.length * 100 : 0}%`;
    $('#semesterProgressText').textContent = `${completed} / ${chapters.length} 已完成`;
    $('#chapterMap').classList.toggle('unit-mode', Boolean(units));
    if (units) renderAdventureMap(units);
    else renderFlatMap(chapters);

    const stars = totalStars();
    $('#headerStars').textContent = stars;
    $('#headerEnergy').textContent = store.stats.energy;
    $('#mistakeCount').textContent = store.mistakes.length;
    $('#mistakeCount').hidden = store.mistakes.length === 0;
    const level = Math.floor(store.stats.energy / 100) + 1;
    const levelEnergy = store.stats.energy % 100;
    $('#levelBadge').textContent = `Lv.${level}`;
    $('#growthText').textContent = `${levelEnergy} / 100`;
    $('#growthBar').style.width = `${levelEnergy}%`;
    const uniqueChapters = Object.values(store.progress).filter((p) => p.stars > 0).length;
    const accuracy = store.stats.answered ? Math.round(store.stats.correct / store.stats.answered * 100) : 0;
    $('#reportChapters').textContent = uniqueChapters;
    $('#reportCorrect').textContent = store.stats.correct;
    $('#reportAccuracy').textContent = `${accuracy}%`;
    $('#mistakeMiniText').textContent = store.mistakes.length ? `有 ${store.mistakes.length} 道错题等你弄懂` : '还没有错题，继续保持！';

    const date = new Date();
    $('#todayLabel').textContent = `${date.getMonth() + 1}月${date.getDate()}日`;
    const goals = [
      { done: store.daily.quizzes >= 1, title: '完成 1 次闯关', tip: '章节挑战或今日挑战都可以', count: `${Math.min(1, store.daily.quizzes)} / 1` },
      { done: store.daily.answered >= 10, title: '认真作答 10 道题', tip: '弄懂思路比只求速度更重要', count: `${Math.min(10, store.daily.answered)} / 10` },
      { done: store.daily.stars >= 5, title: '收集 5 颗小星星', tip: '闯关正确率越高，星星越多', count: `${Math.min(5, store.daily.stars)} / 5` },
    ];
    $('#dailyGoals').innerHTML = goals.map((g) => `<div class="goal-row ${g.done ? 'done' : ''}"><span class="goal-check">${g.done ? '✓' : '○'}</span><div class="goal-copy"><b>${g.title}</b><small>${g.tip}</small></div><span class="goal-count">${g.count}</span></div>`).join('');
    saveStore();
  }

  function renderFlatMap(chapters) {
    const nextId = (chapters.find((c) => chapterProgress(c.id).stars === 0) || chapters[0])?.id;
    $('#chapterMap').innerHTML = chapters.map((chapter, idx) => {
      const p = chapterProgress(chapter.id);
      const color = COLORS[idx % COLORS.length];
      const soft = hexToSoft(color);
      const stars = [1, 2, 3].map((n) => `<span class="${p.stars >= n ? 'on' : ''}">★</span>`).join('');
      return `<article class="chapter-card ${p.stars > 0 ? 'completed' : ''} ${chapter.id === nextId ? 'next-up' : ''}" style="--accent:${color};--accent-soft:${soft}" data-chapter="${chapter.id}">
        <span class="chapter-index">STAGE ${String(chapter.index).padStart(2, '0')}</span>
        <div class="chapter-icon">${chapter.icon}</div>
        <div class="chapter-info"><h3 title="${escapeHtml(chapter.title)}">${escapeHtml(chapter.title)}</h3>
          <div class="chapter-skills">${chapter.skills.map((s) => `<span>${escapeHtml(s)}</span>`).join('')}</div>
          <div class="chapter-stars" title="最佳成绩 ${p.best || 0}%">${stars}</div>
        </div>
        <button class="chapter-play" data-play="${chapter.id}" aria-label="开始${escapeHtml(chapter.title)}">${p.stars > 0 ? '↻' : '▶'}</button>
      </article>`;
    }).join('');
  }

  function renderAdventureMap(units) {
    const allPrevDone = { value: true };
    let currentUnitId = units.find((unit) => unit.stages.some((stage) => chapterProgress(stage.id).stars === 0))?.id || units[units.length - 1].id;
    const unitsContext = `${store.settings.grade}-${store.settings.semester}-${store.settings.textbook}`;
    if (unitsContext !== openUnitsContext) {
      openUnitsContext = unitsContext;
      openUnits.clear();
      openUnits.add(currentUnitId);
    }
    const html = units.map((unit, unitIdx) => {
      const stageHtml = unit.stages.map((stage) => {
        const p = chapterProgress(stage.id);
        const unlocked = Boolean(store.settings.freeMode) || allPrevDone.value;
        allPrevDone.value = allPrevDone.value && p.stars > 0;
        const isBoss = stage.stageType === 'boss';
        const stateLabel = unlocked ? (p.stars > 0 ? '已通关' : isBoss ? 'BOSS' : '可挑战') : '未解锁';
        const stars = [1, 2, 3].map((n) => `<span class="${p.stars >= n ? 'on' : ''}">★</span>`).join('');
        return `<button class="stage-card ${p.stars > 0 ? 'done' : ''} ${unlocked ? '' : 'locked'} ${isBoss ? 'boss' : ''}" style="--unit:${unit.color}" data-play="${stage.id}" data-locked="${unlocked ? 'false' : 'true'}">
          <span class="stage-state">${stateLabel}</span>
          <span class="stage-node">${isBoss ? '👾' : stage.index}</span>
          <h4>${escapeHtml(stage.title)}</h4>
          <p>${stage.skills.slice(0, 2).map(escapeHtml).join(' · ')}</p>
          <div class="stage-stars">${stars}</div>
          <span class="stage-play-hint">${unlocked ? (p.stars > 0 ? '再次挑战 ↻' : isBoss ? '挑战 BOSS ⚔' : '开始闯关 ▶') : '🔒 先完成上一关'}</span>
        </button>`;
      }).join('');
      const completed = unit.stages.filter((stage) => chapterProgress(stage.id).stars > 0).length;
      const earnedStars = unit.stages.reduce((sum, stage) => sum + chapterProgress(stage.id).stars, 0);
      const unitLabels = { g2a_u1: '第一单元', g2a_u2: '第二单元', g2a_u3: '第三单元', g2a_p1: '综合实践', g2a_u4: '第四单元', g2a_p2: '综合实践', g2a_u5: '第五单元' };
      const unitType = unitLabels[unit.id] || `第 ${unitIdx + 1} 单元`;
      const open = openUnits.has(unit.id) || unit.id === currentUnitId;
      return `<section class="unit-card ${open ? 'open' : ''} ${unit.id === currentUnitId ? 'current-unit' : ''}" style="--unit:${unit.color}" data-unit="${unit.id}">
        <button class="unit-head" data-unit-toggle="${unit.id}" aria-expanded="${open}">
          <span class="unit-emblem">${unit.icon}</span>
          <span class="unit-title-wrap"><small>${unitType}</small><h3>${escapeHtml(unit.title)}</h3><p>${escapeHtml(unit.description)}</p></span>
          <span class="unit-progress"><b>${earnedStars} / ${unit.stages.length * 3} ★</b><small>${completed} / ${unit.stages.length} 关完成</small></span>
          <span class="unit-chevron">›</span>
        </button>
        <div class="unit-body"><div class="unit-path">${stageHtml}</div></div>
      </section>`;
    }).join('');
    $('#chapterMap').innerHTML = `<div class="unit-list">${html}</div>`;
  }

  function hexToSoft(hex) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.round(((n >> 16) & 255) * 0.15 + 255 * 0.85);
    const g = Math.round(((n >> 8) & 255) * 0.15 + 255 * 0.85);
    const b = Math.round((n & 255) * 0.15 + 255 * 0.85);
    return `rgb(${r}, ${g}, ${b})`;
  }

  // ---------- 闯关与出题 ----------
  function currentChapters() { return getChapters(store.settings.grade, store.settings.semester, store.settings.textbook); }

  function startChapter(chapter) {
    const questions = generateQuestions(chapter, 8);
    if (questions.length < 1) { toast('题目生成失败，请稍后再试。', 'error'); return; }
    const isBoss = chapter.stageType === 'boss';
    const stageMeta = chapter.unitId
      ? `${GRADE_META[chapter.grade].label} · 人教版2025新 · ${chapter.unitTitle} · 第 ${chapter.indexInUnit} 关`
      : `${GRADE_META[chapter.grade].label} · ${TEXTBOOKS.find((b) => b.id === chapter.textbook)?.label || '教材'} · 第 ${chapter.index} 站`;
    launchQuiz({
      kind: 'chapter', title: chapter.title, icon: chapter.icon,
      meta: stageMeta,
      chapterId: chapter.id, chapterRef: chapter, questions,
      boss: isBoss, bossName: chapter.bossName || '单元守关怪',
    });
  }

  function startDailyChallenge() {
    ensureDaily();
    const all = getGradeChapters(store.settings.grade, store.settings.textbook);
    const selected = shuffle(all).slice(0, 8);
    const questions = selected.flatMap((chapter) => generateQuestions(chapter, 1));
    launchQuiz({
      kind: 'daily', title: '今日能量挑战', icon: '☀️',
      meta: `${GRADE_META[store.settings.grade].label} · 混合知识点 · ${selected.length} 题`,
      chapterId: `daily-${todayKey()}`, chapterRef: null, questions,
    });
  }

  function startMistakeChallenge() {
    if (!store.mistakes.length) { toast('错题本是空的，先保持下去吧！'); return; }
    const questions = store.mistakes.slice(0, 8).map((item) => ({ ...item.question, _mistakeId: item.id }));
    launchQuiz({
      kind: 'mistakes', title: '错题重新挑战', icon: '📕', meta: `从错题本精选 ${questions.length} 题 · 弄懂就是进步`,
      chapterId: 'mistakes-session', chapterRef: null, questions,
    });
  }

  function launchQuiz(config) {
    lastResultData = null;
    quiz = {
      ...config, questions: config.questions,
      index: 0, correct: 0, wrong: 0, combo: 0, maxCombo: 0, energy: 0, hearts: 3,
      boss: Boolean(config.boss), bossHp: config.boss ? config.questions.length : 0, bossMax: config.questions.length,
      answers: [], startedAt: Date.now(),
    };
    answered = false; inputValue = '';
    $('#resultOverlay').hidden = true;
    $('#resultReview').hidden = true;
    $('#floatingFx').innerHTML = '';
    $('#homeView').hidden = true;
    $('#gameView').hidden = false;
    window.scrollTo({ top: 0, behavior: 'instant' });
    $('#gameChapterIcon').textContent = config.icon;
    $('#gameChapterTitle').textContent = config.title;
    $('#gameChapterMeta').textContent = config.meta;
    $('#gameSoundBtn').classList.toggle('muted', !soundOn);
    buildQuestNodes();
    updateBossUI();
    renderQuestion();
    playClick();
  }

  function buildQuestNodes() {
    const count = quiz.questions.length;
    $('#questNodes').innerHTML = quiz.questions.map((_, i) => `<span class="quest-node" data-node="${i}">${i + 1}</span>`).join('');
    $('#questLineFill').style.width = '0%';
    $('#bossNode').classList.remove('reached');
  }

  function renderQuestion() {
    if (!quiz) return;
    answered = false; inputValue = '';
    interactiveState = null;
    const q = quiz.questions[quiz.index];
    const total = quiz.questions.length;
    const stageNames = ['热身启动', '穿过星光小径', '跨过数字桥', '进入智慧森林', '解开能量锁', '挑战迷雾山谷', '点亮最后一颗星', '开启终点宝箱'];
    $('#questionCounter').textContent = `第 ${quiz.index + 1} / ${total} 题`;
    $('#questStageLabel').textContent = stageNames[Math.min(stageNames.length - 1, Math.floor(quiz.index / Math.max(1, total) * stageNames.length))];
    $('#questionBadge').textContent = quiz.kind === 'daily' ? '今日混合挑战' : quiz.kind === 'mistakes' ? '错题再挑战' : `${quiz.chapterRef?.skills[0] || '知识闯关'} · 第 ${quiz.index + 1} 题`;
    $('#comboBadge').textContent = `🔥 连击 × ${quiz.combo}`;
    $('#comboBadge').classList.toggle('active', quiz.combo >= 2);
    $('#questionPrompt').textContent = q.prompt;
    const visual = $('#questionVisual');
    const visualHtml = renderVisual(q.visual);
    visual.hidden = !visualHtml;
    visual.innerHTML = visualHtml || '';
    $('#answerArea').style.opacity = '1';
    $('#feedbackPanel').hidden = true;
    $('#feedbackPanel').className = 'feedback-panel';
    $('#quizCard').classList.remove('answered');
    $('#coachFox').textContent = '🦊';
    $('#coachFox').classList.remove('happy');
    $('#coachText').textContent = q.kind === 'choice' ? '先读懂题目，再选出你认为正确的答案。' : q.kind === 'interactive' ? '这一关要亲自动手操作。按提示完成后，再提交你的挑战结果。' : '在右边或者下面的数字键盘里输入答案，再点“确认”。';
    updateSessionUI();
    updateQuestUI();
    updateBossUI();
    renderAnswerArea(q);
  }

  function updateBossUI(hit = false) {
    const box = $('#bossBattle');
    if (!quiz?.boss) { box.hidden = true; return; }
    box.hidden = false;
    $('#bossName').textContent = quiz.bossName;
    $('#bossHpText').textContent = `${quiz.bossHp} / ${quiz.bossMax}`;
    $('#bossHpFill').style.width = `${quiz.bossMax ? quiz.bossHp / quiz.bossMax * 100 : 0}%`;
    $('#bossPortrait').textContent = quiz.bossHp > 0 ? '👾' : '💫';
    if (hit) { $('#bossPortrait').classList.remove('hit'); void $('#bossPortrait').offsetWidth; $('#bossPortrait').classList.add('hit'); }
  }

  function updateSessionUI() {
    if (!quiz) return;
    $('#sessionCorrect').textContent = quiz.correct;
    $('#sessionCombo').textContent = quiz.combo;
    $('#sessionEnergy').textContent = quiz.energy;
    $('#energyMeterFill').style.width = `${Math.min(100, quiz.energy / (quiz.questions.length * 16) * 100)}%`;
    $('#heartCount').textContent = quiz.hearts;
  }

  function updateQuestUI() {
    if (!quiz) return;
    $$('.quest-node').forEach((node, i) => {
      node.classList.remove('current');
      if (i === quiz.index && !answered) node.classList.add('current');
    });
    const done = quiz.answers.length;
    $('#questLineFill').style.width = `${Math.min(100, done / quiz.questions.length * 100)}%`;
  }

  function renderAnswerArea(q) {
    const area = $('#answerArea');
    if (q.kind === 'interactive') {
      area.onclick = null;
      renderInteractive(q);
      return;
    }
    if (q.kind === 'choice') {
      area.innerHTML = `<div class="choice-grid">${q.options.map((opt, i) => `<button class="choice-btn" data-choice="${i}" style="--choice-color:${COLORS[i]}"><span class="choice-key">${CHOICE_KEYS[i]}</span><span>${escapeHtml(opt)}</span></button>`).join('')}</div>`;
    } else {
      area.innerHTML = `<div class="number-pad-wrap"><div class="answer-input-display empty" id="answerDisplay"></div><div class="number-pad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button class="num-key" data-key="${n}">${n}</button>`).join('')}
        <button class="num-key utility" data-key="dot">.</button><button class="num-key" data-key="0">0</button><button class="num-key utility" data-key="back">⌫</button>
        <button class="num-key utility" data-key="clear" style="grid-column:span 2">清空</button><button class="num-key confirm" data-key="submit">确认答案 ✓</button>
      </div><div class="answer-hint">提示：小数请用“.”，输入完成后按 Enter 也可以确认</div></div>`;
    }
    pendingChoiceHandler = (event) => {
      const button = event.target.closest('[data-choice]');
      if (button && !answered) submitAnswer(q.options[Number(button.dataset.choice)], button);
    };
    area.onclick = (event) => {
      const choice = event.target.closest('[data-choice]');
      if (choice && !answered) { submitAnswer(q.options[Number(choice.dataset.choice)], choice); return; }
      const key = event.target.closest('[data-key]');
      if (key && !answered) handleKey(key.dataset.key);
    };
  }

  function interactiveShell(inner, submitLabel = '提交挑战 ✓') {
    return `<div class="interactive-stage"><div id="interactiveRoot">${inner}</div><div class="interactive-submit-row"><button class="primary-btn" id="interactiveSubmitBtn"><span>${submitLabel}</span><b>→</b></button></div></div>`;
  }

  function renderInteractive(q) {
    if (q.subtype === 'sort') {
      interactiveState = { selected: null, assign: {} };
      paintSort(q);
    } else if (q.subtype === 'array') {
      interactiveState = { cells: new Set() };
      paintArray(q);
    } else if (q.subtype === 'share') {
      interactiveState = { bins: Array(q.data.groups).fill(0) };
      paintShare(q);
    } else if (q.subtype === 'route') {
      interactiveState = { pos: [...q.data.start] };
      paintRoute(q);
    }
  }

  function bindInteractive(q, checker) {
    const root = $('#interactiveRoot');
    const submit = $('#interactiveSubmitBtn');
    if (submit) submit.addEventListener('click', () => {
      if (answered) return;
      const result = checker();
      submitAnswer(result.summary || '完成互动挑战', submit, Boolean(result.ok));
    });
    return root;
  }

  function paintSort(q) {
    const st = interactiveState, area = $('#answerArea');
    const pool = q.data.items.filter((item) => st.assign[item.id] === undefined);
    const inner = `<div class="interactive-pool">${pool.map((item) => `<button class="drag-item ${st.selected === item.id ? 'selected' : ''}" data-pick="${item.id}" title="${escapeHtml(item.name)}">${item.emoji}<span>${escapeHtml(item.name)}</span></button>`).join('')}</div>
      <div class="sort-bins" style="--bins:${q.data.bins.length}">${q.data.bins.map((bin) => `<button class="sort-bin" data-bin="${bin.id}"><div class="bin-head"><span>${bin.icon}</span>${escapeHtml(bin.name)}</div><div class="bin-items">${q.data.items.filter((item) => st.assign[item.id] === bin.id).map((item) => `<span class="drag-item" data-return="${item.id}" title="点一下放回物品区">${item.emoji}</span>`).join('')}</div></button>`).join('')}</div>`;
    area.innerHTML = interactiveShell(inner);
    const root = bindInteractive(q, () => {
      const ok = q.data.items.every((item) => st.assign[item.id] === item.cat);
      return { ok, summary: ok ? '所有物品分类正确' : '物品还没有全部分到正确的筐里' };
    });
    root.onclick = (event) => {
      const pick = event.target.closest('[data-pick]');
      if (pick) { st.selected = st.selected === pick.dataset.pick ? null : pick.dataset.pick; playClick(); paintSort(q); return; }
      const bin = event.target.closest('[data-bin]');
      if (bin && st.selected) { st.assign[st.selected] = Number(bin.dataset.bin); st.selected = null; tone(480, 0.06, 'sine', 0.025); paintSort(q); return; }
      const ret = event.target.closest('[data-return]');
      if (ret) { delete st.assign[ret.dataset.return]; st.selected = null; playClick(); paintSort(q); return; }
    };
  }

  function paintArray(q) {
    const st = interactiveState, area = $('#answerArea'), d = q.data;
    const cells = [];
    for (let r = 0; r < d.maxRows; r += 1) for (let c = 0; c < d.maxCols; c += 1) {
      const key = `${r}-${c}`;
      cells.push(`<button class="array-cell ${st.cells.has(key) ? 'on' : ''}" data-cell="${key}" aria-label="第${r + 1}行第${c + 1}列"></button>`);
    }
    const inner = `<div class="array-builder" style="grid-template-columns:repeat(${d.maxCols},35px)">${cells.join('')}</div><div class="builder-tools"><button class="mini-tool-btn" data-builder-clear>清空重摆</button><span style="font-size:9px;color:#6d879f">目标：${d.rows} 行 × ${d.cols} 列</span></div>`;
    area.innerHTML = interactiveShell(inner);
    const root = bindInteractive(q, () => {
      if (st.cells.size !== d.rows * d.cols) return { ok: false, summary: `摆了 ${st.cells.size} 个圆点` };
      const pts = [...st.cells].map((x) => x.split('-').map(Number));
      const minR = Math.min(...pts.map((p) => p[0])), maxR = Math.max(...pts.map((p) => p[0]));
      const minC = Math.min(...pts.map((p) => p[1])), maxC = Math.max(...pts.map((p) => p[1]));
      const h = maxR - minR + 1, w = maxC - minC + 1;
      const rectangular = h * w === st.cells.size;
      const orientation = (h === d.rows && w === d.cols) || (h === d.cols && w === d.rows);
      return { ok: rectangular && orientation, summary: `摆出了 ${h} × ${w} 的阵列` };
    });
    root.onclick = (event) => {
      if (event.target.closest('[data-builder-clear]')) { st.cells.clear(); playClick(); paintArray(q); return; }
      const cell = event.target.closest('[data-cell]'); if (!cell) return;
      if (st.cells.has(cell.dataset.cell)) st.cells.delete(cell.dataset.cell); else st.cells.add(cell.dataset.cell);
      tone(st.cells.has(cell.dataset.cell) ? 520 : 330, 0.05, 'sine', 0.025); paintArray(q);
    };
  }

  function paintShare(q) {
    const st = interactiveState, area = $('#answerArea'), d = q.data;
    const used = st.bins.reduce((a, b) => a + b, 0), remaining = d.total - used;
    const inner = `<div class="share-token-pool ${remaining === 0 ? 'empty' : ''}">${Array.from({ length: remaining }, () => `<span>${d.item}</span>`).join('')}</div>
      <div class="share-bins" style="--bins:${d.groups}">${st.bins.map((count, i) => `<button class="share-bin" data-share-bin="${i}"><div class="bin-head"><span>🍽️</span>第 ${i + 1} 盘 · ${count} 个</div><div class="bin-items">${Array.from({ length: count }, () => `<span class="drag-item" data-take="${i}" title="分完后可点一下拿回一个">${d.item}</span>`).join('')}</div></button>`).join('')}</div><div class="builder-tools"><button class="mini-tool-btn" data-share-reset>重新分配</button></div>`;
    area.innerHTML = interactiveShell(inner);
    const root = bindInteractive(q, () => {
      const ok = remaining === 0 && st.bins.every((n) => n === d.total / d.groups);
      return { ok, summary: `每盘放了 ${st.bins.join('、')} 个` };
    });
    root.onclick = (event) => {
      if (event.target.closest('[data-share-reset]')) { st.bins.fill(0); playClick(); paintShare(q); return; }
      const bin = event.target.closest('[data-share-bin]');
      if (bin && remaining > 0) { st.bins[Number(bin.dataset.shareBin)] += 1; tone(470, 0.05, 'sine', 0.025); paintShare(q); return; }
      const take = event.target.closest('[data-take]');
      if (take) { const i = Number(take.dataset.take); if (st.bins[i] > 0) st.bins[i] -= 1; playClick(); paintShare(q); return; }
    };
  }

  function paintRoute(q) {
    const st = interactiveState, area = $('#answerArea'), d = q.data;
    const cells = [];
    for (let r = 0; r < d.size; r += 1) for (let c = 0; c < d.size; c += 1) {
      const isPlayer = st.pos[0] === r && st.pos[1] === c, isTarget = d.target[0] === r && d.target[1] === c;
      cells.push(`<div class="route-cell ${isTarget ? 'target' : ''} ${isPlayer ? 'player' : ''}">${isPlayer ? '🧭' : isTarget ? '⭐' : ''}</div>`);
    }
    const inner = `<div class="route-board" style="grid-template-columns:repeat(${d.size},43px)">${cells.join('')}</div><div class="route-dpad"><button class="route-move up" data-move="up">↑ 北</button><button class="route-move left" data-move="left">← 西</button><button class="route-move down" data-move="down">↓ 南</button><button class="route-move right" data-move="right">→ 东</button></div><div class="builder-tools"><button class="mini-tool-btn" data-route-reset>回到起点</button></div>`;
    area.innerHTML = interactiveShell(inner);
    const root = bindInteractive(q, () => ({ ok: st.pos[0] === d.target[0] && st.pos[1] === d.target[1], summary: st.pos[0] === d.target[0] && st.pos[1] === d.target[1] ? '成功到达星星' : '还没有走到星星' }));
    root.onclick = (event) => {
      if (event.target.closest('[data-route-reset]')) { st.pos = [...d.start]; playClick(); paintRoute(q); return; }
      const btn = event.target.closest('[data-move]'); if (!btn) return;
      const delta = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] }[btn.dataset.move];
      const nr = st.pos[0] + delta[0], nc = st.pos[1] + delta[1];
      if (nr >= 0 && nr < d.size && nc >= 0 && nc < d.size) { st.pos = [nr, nc]; tone(400 + (nr + nc) * 25, 0.05, 'sine', 0.025); }
      paintRoute(q);
    };
  }

  function handleKey(key) {
    if (answered || !quiz) return;
    const q = quiz.questions[quiz.index];
    if (q.kind !== 'input') return;
    if (/^\d$/.test(key)) { if (inputValue.length < 12) inputValue += key; }
    else if (key === 'dot') { if (!inputValue.includes('.')) inputValue += inputValue ? '.' : '0.'; }
    else if (key === 'back') inputValue = inputValue.slice(0, -1);
    else if (key === 'clear') inputValue = '';
    else if (key === 'submit') { if (inputValue === '') { toast('请先输入答案哦'); tone(190, 0.08); return; } submitAnswer(inputValue, null); return; }
    updateInputDisplay();
    playClick();
  }

  function updateInputDisplay() {
    const display = $('#answerDisplay'); if (!display) return;
    display.textContent = inputValue;
    display.classList.toggle('empty', inputValue === '');
  }

  function submitAnswer(userAnswer, clickedButton, correctOverride = null) {
    if (answered || !quiz) return;
    answered = true;
    const q = quiz.questions[quiz.index];
    const correct = correctOverride === null ? isCorrect(q, userAnswer) : Boolean(correctOverride);
    quiz.answers.push({ question: q, userAnswer: String(userAnswer), correct });

    if (q.kind === 'choice') {
      $$('.choice-btn').forEach((btn) => {
        const value = q.options[Number(btn.dataset.choice)];
        btn.disabled = true;
        if (value === q.answer) btn.classList.add('correct');
        else if (btn === clickedButton) btn.classList.add('wrong');
        else btn.classList.add('dimmed');
      });
    } else if (q.kind === 'input') {
      $$('.num-key').forEach((btn) => { btn.disabled = true; });
      const display = $('#answerDisplay');
      if (display) { display.textContent = inputValue; display.classList.remove('empty'); display.style.borderColor = correct ? '#57bfa0' : '#ef7775'; display.style.background = correct ? '#effaf6' : '#fff4f3'; }
    } else if (q.kind === 'interactive') {
      $$('#interactiveRoot button').forEach((btn) => { btn.disabled = true; });
    }

    ensureDaily();
    store.stats.answered += 1;
    store.daily.answered += 1;
    if (correct) {
      quiz.correct += 1; quiz.combo += 1; quiz.maxCombo = Math.max(quiz.maxCombo, quiz.combo);
      const earned = 10 + Math.min(5, Math.max(0, quiz.combo - 1)) * 2;
      quiz.energy += earned;
      store.stats.correct += 1; store.stats.energy += earned; store.daily.correct += 1;
      if (quiz.boss) { quiz.bossHp = Math.max(0, quiz.bossHp - 1); updateBossUI(true); }
      // 在普通闯关中答对同题，会自动从错题本移除。
      store.mistakes = store.mistakes.filter((m) => m.id !== q._mistakeId && !(m.chapterId === quiz.chapterId && m.question.prompt === q.prompt));
      showFeedback(true, q, earned);
      spawnScore(`+${earned} 能量`, true);
      playCorrect();
      $('#coachFox').textContent = ['🦊', '😄', '🥳', '🤩'][Math.min(3, quiz.combo)];
      $('#coachFox').classList.add('happy');
      $('#coachText').textContent = quiz.combo >= 3 ? `太厉害了！已经连续答对 ${quiz.combo} 题，保持这个节奏！` : pickCoach(['思路很清楚，就是这样！', '答对啦！读懂题意是解题的第一步。', '漂亮！你的能量又增加了。', '稳稳拿下，继续向前！']);
    } else {
      quiz.wrong += 1; quiz.combo = 0; quiz.hearts = Math.max(0, quiz.hearts - 1); quiz.energy += 2;
      store.stats.energy += 2;
      if (quiz.boss) updateBossUI(false);
      addMistake(q, userAnswer);
      showFeedback(false, q, 2);
      spawnScore('+2 加油能量', false);
      playWrong();
      $('#heartCounter').classList.remove('pulse'); void $('#heartCounter').offsetWidth; $('#heartCounter').classList.add('pulse');
      $('#coachFox').textContent = '🤔';
      $('#coachText').textContent = '差一点就对了！读一读下面的解析，把这一步想明白，就真正学会啦。';
    }
    const node = $(`.quest-node[data-node="${quiz.index}"]`);
    if (node) { node.classList.remove('current'); node.classList.add(correct ? 'correct' : 'wrong'); node.textContent = correct ? '✓' : '!' ; }
    if (quiz.index === quiz.questions.length - 1) $('#questLineFill').style.width = '100%';
    updateSessionUI(); updateQuestUI(); saveStore();
  }

  function pickCoach(list) { return list[Math.floor(Math.random() * list.length)]; }

  function showFeedback(correct, q, earned) {
    const panel = $('#feedbackPanel');
    panel.hidden = false; panel.className = `feedback-panel ${correct ? 'correct' : 'wrong'}`;
    $('#feedbackIcon').textContent = correct ? '✓' : '💡';
    const bossHit = correct && quiz.boss ? '击中 BOSS！' : '';
    $('#feedbackTitle').textContent = correct ? `${bossHit}${pickCoach(['答对啦，能量满满！', '太棒了，思路正确！', '漂亮，这一题拿下！'])}` : q.kind === 'interactive' ? '差一点！对照解析看看哪里需要调整' : `差一点！正确答案是：${q.answer}`;
    $('#feedbackExplanation').textContent = q.explanation;
    const isLast = quiz.index === quiz.questions.length - 1;
    $('#nextQuestionBtn').innerHTML = `<span>${isLast ? '查看闯关成绩' : '继续前进'}</span><b>→</b>`;
    if (isLast) $('#bossNode').classList.add('reached');
    $('#answerArea').style.opacity = '.82';
  }

  function nextQuestion() {
    if (!answered || !quiz) return;
    if (quiz.index >= quiz.questions.length - 1) { finishQuiz(); return; }
    quiz.index += 1;
    $('#answerArea').style.opacity = '1';
    renderQuestion();
    playClick();
  }

  function addMistake(question, userAnswer) {
    if (question._mistakeId) {
      const existing = store.mistakes.find((m) => m.id === question._mistakeId);
      if (existing) {
        existing.userAnswer = String(userAnswer);
        existing.question = { ...question };
        delete existing.question._mistakeId;
        return;
      }
    }
    const chapterId = quiz.chapterId || 'mixed';
    const item = {
      id: `${chapterId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      chapterId, chapterTitle: quiz.title, chapterIcon: quiz.icon, chapterMeta: quiz.meta,
      question: { ...question }, userAnswer: String(userAnswer), createdAt: Date.now(),
    };
    store.mistakes = store.mistakes.filter((m) => !(m.chapterId === chapterId && m.question.prompt === question.prompt));
    store.mistakes.unshift(item);
    store.mistakes = store.mistakes.slice(0, 60);
  }

  function spawnScore(text, positive) {
    const el = document.createElement('div');
    el.className = 'float-score'; el.textContent = text;
    if (!positive) el.style.color = '#e9795f';
    el.style.left = `${50 + (Math.random() * 18 - 9)}%`; el.style.top = `${42 + Math.random() * 12}%`;
    $('#floatingFx').appendChild(el);
    setTimeout(() => el.remove(), 1100);
  }

  function finishQuiz() {
    const total = quiz.questions.length;
    const accuracy = Math.round(quiz.correct / total * 100);
    const stars = accuracy >= 90 ? 3 : accuracy >= 80 ? 2 : accuracy >= 60 ? 1 : 0;
    ensureDaily();
    store.daily.quizzes += 1; store.daily.stars += stars;
    if (quiz.kind === 'chapter' && quiz.chapterRef) {
      const prev = chapterProgress(quiz.chapterId);
      store.progress[quiz.chapterId] = { stars: Math.max(prev.stars || 0, stars), best: Math.max(prev.best || 0, accuracy), plays: (prev.plays || 0) + 1, updatedAt: Date.now() };
    }
    saveStore();
    lastResultData = { accuracy, stars, total, correct: quiz.correct, energy: quiz.energy, maxCombo: quiz.maxCombo, answers: quiz.answers };
    const messages = [
      '别着急，先看看本次解析，把没弄懂的地方补上，再来一次一定更棒！',
      '基础已经掌握啦！再细心一点，下一次就能向两颗星出发。',
      '表现很棒！只有少数地方需要再检查，你已经很接近满星了。',
      '太出色了！思路清晰又认真，三颗星全部点亮！',
    ];
    const bossDefeated = quiz.boss && quiz.bossHp <= 0;
    $('#resultKicker').textContent = bossDefeated ? 'BOSS DEFEATED' : stars === 3 ? 'PERFECT QUEST' : stars > 0 ? 'MISSION COMPLETE' : 'KEEP GOING';
    $('#resultTitle').textContent = quiz.boss ? (bossDefeated ? 'BOSS 击败！关卡通过！' : `BOSS 还剩 ${quiz.bossHp} 点能量`) : (stars === 3 ? '满星闯关成功！' : stars > 0 ? '闯关完成，真棒！' : '完成挑战，再试一次！');
    $('#resultSubtitle').textContent = quiz.kind === 'chapter' ? `「${quiz.title}」本次探险结束` : `「${quiz.title}」本次挑战结束`;
    $$('#resultStars span').forEach((s, i) => { s.classList.toggle('on', i < stars); s.style.animationDelay = `${i * 0.12}s`; });
    $('#resultCorrect').textContent = `${quiz.correct} / ${total}`;
    $('#resultAccuracy').textContent = `${accuracy}%`;
    $('#resultEnergy').textContent = `+${quiz.energy}`;
    $('#resultCombo').textContent = quiz.maxCombo;
    const finalMessage = quiz.boss && !bossDefeated ? `每题答对可以攻击 BOSS 一次。看看本次解析，把没掌握的地方补上，再来挑战 ${quiz.bossName}！` : messages[stars];
    $('#resultMessage').innerHTML = `<span>${bossDefeated ? '⚔️' : stars === 3 ? '🥳' : stars > 0 ? '🦊' : '🌱'}</span><p>${finalMessage}</p>`;
    renderReviewList();
    $('#resultReview').hidden = true;
    $('#confettiLayer').innerHTML = stars >= 2 ? Array.from({ length: 28 }, (_, i) => `<i style="left:${(i * 37) % 100}%;--c:${['#ffc94f', '#ff8b61', '#57bfa0', '#4b9fe0', '#8a78e6', '#ef7394'][i % 6]};--d:${2.2 + (i % 5) * 0.35}s;--delay:${(i % 7) * 0.14}s"></i>`).join('') : '';
    $('#resultOverlay').hidden = false;
    $('#resultOverlay').scrollTop = 0;
    if (stars >= 2) playWin(); else if (stars === 1) playCorrect(); else playWrong();
  }

  function renderReviewList() {
    if (!lastResultData) return;
    $('#resultReview').innerHTML = lastResultData.answers.map((item, i) => `<div class="review-item ${item.correct ? 'correct' : 'wrong'}"><div class="review-head"><span>第 ${i + 1} 题 · ${item.correct ? '答对了' : '需要再看一看'}</span><span>你的答案：${escapeHtml(item.userAnswer)}</span></div><p>${escapeHtml(item.question.prompt)}</p><div class="review-answer"><b>正确答案：${escapeHtml(String(item.question.answer))}</b>　${escapeHtml(item.question.explanation)}</div></div>`).join('');
  }

  function exitQuiz() {
    $('#gameView').hidden = true;
    $('#homeView').hidden = false;
    $('#resultOverlay').hidden = true;
    quiz = null; answered = false;
    $('#floatingFx').innerHTML = '';
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    renderHome();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function retryCurrentChallenge() {
    if (!quiz) return;
    const previous = quiz;
    $('#resultOverlay').hidden = true;
    if (previous.kind === 'chapter') startChapter(previous.chapterRef);
    else if (previous.kind === 'daily') startDailyChallenge();
    else if (previous.kind === 'mistakes') startMistakeChallenge();
  }

  // ---------- 错题本 ----------
  function openMistakes() {
    renderMistakes();
    $('body').style.overflow = 'hidden';
    $('#mistakesModal').classList.add('visible');
    playClick();
  }

  function closeModal(id) {
    $('#' + id).classList.remove('visible');
    if (!$$('.modal-layer.visible').length) $('body').style.overflow = '';
  }

  function renderMistakes() {
    const list = $('#mistakeList');
    $('#mistakeSummary').textContent = store.mistakes.length ? `共 ${store.mistakes.length} 道错题，建议先读完解析再重做` : '暂无错题';
    $('#retryMistakesBtn').disabled = !store.mistakes.length;
    if (!store.mistakes.length) {
      list.innerHTML = '<div class="empty-state"><span>🌱</span><b>错题本是空的</b><p>答错的题会自动收藏在这里，弄懂后回来重新挑战吧。</p></div>';
      return;
    }
    list.innerHTML = store.mistakes.map((item) => `<article class="mistake-item" data-mistake="${item.id}">
      <div><div class="mistake-meta"><span>${item.chapterIcon || '📘'} ${escapeHtml(item.chapterTitle)}</span><span>你的答案：${escapeHtml(item.userAnswer)}</span></div>
        <h4>${escapeHtml(item.question.prompt)}</h4><div class="mistake-explain"><b>正确答案：${escapeHtml(String(item.question.answer))}</b><br>${escapeHtml(item.question.explanation)}</div></div>
      <button class="mistake-remove" data-remove="${item.id}">已弄懂，移除</button>
    </article>`).join('');
  }

  // ---------- 题目图形渲染 ----------
  function renderVisual(v) {
    if (!v) return '';
    if (v.type === 'objects') return `<div><div class="visual-objects">${Array.from({ length: v.count }, (_, i) => `<span style="animation-delay:${i * 0.025}s">${v.item}</span>`).join('')}</div>${v.label ? `<span class="visual-label">${escapeHtml(v.label)}</span>` : ''}</div>`;
    if (v.type === 'sequence') return `<div><div class="visual-sequence">${v.items.map((item) => `<span>${item}</span>`).join('')}</div>${v.label ? `<span class="visual-label">${escapeHtml(v.label)}</span>` : ''}</div>`;
    if (v.type === 'twoGroups') return `<div class="two-groups"><div class="object-group"><div class="group-items">${Array.from({ length: v.a }, () => `<span>${v.aItem}</span>`).join('')}</div><b>${escapeHtml(v.aName)}</b></div><div class="object-group"><div class="group-items">${Array.from({ length: v.b }, () => `<span>${v.bItem}</span>`).join('')}</div><b>${escapeHtml(v.bName)}</b></div></div>`;
    if (v.type === 'numberSequence') return `<div class="visual-number-sequence">${v.items.map((item) => `<span>${escapeHtml(item)}</span>`).join('')}</div>`;
    if (v.type === 'place' || v.type === 'place4') return `<div class="visual-place">${(v.type === 'place' ? [['十位', v.tens], ['个位', v.ones]] : [['千位', v.digits[0]], ['百位', v.digits[1]], ['十位', v.digits[2]], ['个位', v.digits[3]]]).map(([label, value]) => `<div class="place-col"><b>${value}</b><span>${label}</span></div>`).join('')}</div>`;
    if (v.type === 'clock') return clockSvg(v.h, v.m);
    if (v.type === 'money') return `<div class="visual-coins"><span class="coin-card">${v.yuan} 元</span><span style="font-size:20px;font-weight:900">＋</span><span class="coin-card">${v.jiao} 角</span></div>`;
    if (v.type === 'shape') return shapeSvg(v.shape, v.dims, v.labels);
    if (v.type === 'logicPeople') return `<div class="visual-logic-people">${v.people.map((name, i) => `<div class="logic-person"><span>${v.icons[i]}</span><b>${escapeHtml(name)}</b></div>`).join('')}</div>`;
    if (v.type === 'venn') return `<div class="visual-venn"><div class="venn-circle">${v.a}</div><div class="venn-circle b">${v.both}</div><div class="venn-circle">${v.b}</div></div>`;
    if (v.type === 'bars') return barsSvg(v);
    if (v.type === 'table') return `<div class="visual-table"><table><thead><tr>${v.headers.map((x) => `<th>${escapeHtml(x)}</th>`).join('')}</tr></thead><tbody>${v.rows.map((row) => `<tr>${row.map((x) => `<td>${escapeHtml(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    if (v.type === 'line') return lineSvg(v);
    if (v.type === 'pie') return pieChart(v);
    if (v.type === 'fractionBar') return fractionBarHtml(v.parts, v.filled);
    if (v.type === 'fractionCompare') return `<div class="fraction-compare"><b>${v.a[0]}/${v.a[1]}</b><span>？</span><b>${v.b[0]}/${v.b[1]}</b></div>`;
    if (v.type === 'grid') return `<div class="visual-grid">${Array.from({ length: 64 }, (_, i) => { const col = i % 8 + 1, row = Math.floor(i / 8) + 1; return `<span class="grid-cell ${col === v.col && row === v.row ? 'marked' : ''}"></span>`; }).join('')}</div>`;
    if (v.type === 'compass') return compassHtml();
    if (v.type === 'angle') return angleSvg(v.deg);
    if (v.type === 'triangleAngles') return triangleAnglesSvg(v.a, v.b);
    if (v.type === 'dotsTriangle') return dotsTriangle(v.k);
    if (v.type === 'squareArray') return squareArray(v.k);
    if (v.type === 'numberLine') return numberLine(v);
    if (v.type === 'solid') return solidSvg(v);
    if (v.type === 'rotation') return rotationSvg(v.deg);
    if (v.type === 'motion') return `<div class="visual-motion"><div class="motion-icon">${v.icon}</div></div>`;
    if (v.type === 'balls') return `<div class="visual-balls">${Array.from({ length: v.red }, () => '<i style="--c:#ef6b6b"></i>').join('')}${Array.from({ length: v.blue || 0 }, () => `<i style="--c:${v.white ? '#fff' : '#5e9fe0'};${v.white ? 'border:1px solid #bacdd9' : ''}"></i>`).join('')}</div>`;
    if (v.type === 'chickenRabbit') return `<div style="display:flex;gap:12px"><span class="coin-card">头：${v.heads} 个</span><span class="coin-card">脚：${v.legs} 只</span></div>`;
    if (v.type === 'cubes') return cubesHtml(v);
    if (v.type === 'array') return arrayHtml(v);
    if (v.type === 'circle') return circleSvg(v);
    if (v.type === 'ruler') return `<div class="ruler-visual"><div class="ruler-strip"></div><div class="ruler-object" style="width:${Math.min(88, 10 + v.value * 8)}%"></div></div>`;
    if (v.type === 'segment') return `<svg class="shape-svg" viewBox="0 0 190 122"><line x1="25" y1="62" x2="165" y2="62" stroke="#4b9fe0" stroke-width="5" stroke-linecap="round"/><circle cx="25" cy="62" r="6" fill="#ffbd48"/><circle cx="165" cy="62" r="6" fill="#ffbd48"/><text x="95" y="46" text-anchor="middle">线段</text></svg>`;
    if (v.type === 'segmentCompare') return `<svg class="shape-svg" viewBox="0 0 190 122"><line x1="25" y1="42" x2="125" y2="42" stroke="#4b9fe0" stroke-width="5" stroke-linecap="round"/><circle cx="25" cy="42" r="5" fill="#ffbd48"/><circle cx="125" cy="42" r="5" fill="#ffbd48"/><text x="75" y="30" text-anchor="middle">${v.a} 厘米</text><line x1="25" y1="82" x2="165" y2="82" stroke="#ff8b61" stroke-width="5" stroke-linecap="round"/><circle cx="25" cy="82" r="5" fill="#ffbd48"/><circle cx="165" cy="82" r="5" fill="#ffbd48"/><text x="95" y="105" text-anchor="middle">比第一条长 ${v.d} 厘米</text></svg>`;
    if (v.type === 'bodyRuler') return `<div class="visual-logic-people"><div class="logic-person"><span>👐</span><b>一庹</b></div><div class="logic-person"><span>🤏</span><b>一拃</b></div><div class="logic-person"><span>🚶</span><b>一步</b></div><div class="logic-person"><span>🦶</span><b>一脚</b></div></div>`;
    if (v.type === 'pictograph') return `<div class="pictograph">${v.labels.map((label, i) => `<div class="pictograph-row"><span>${label}</span><div class="pictograph-icons">${Array.from({ length: v.values[i] }, () => `<span>${v.icon}</span>`).join('')}</div><b>${v.values[i]}</b></div>`).join('')}</div>`;
    return '';
  }

  function clockSvg(h, m) {
    const cx = 60, cy = 60, r = 46;
    const marks = Array.from({ length: 12 }, (_, i) => { const a = (i * 30 - 90) * Math.PI / 180; const r1 = i % 3 === 0 ? 36 : 39, r2 = 42; return `<line x1="${cx + Math.cos(a) * r1}" y1="${cy + Math.sin(a) * r1}" x2="${cx + Math.cos(a) * r2}" y2="${cy + Math.sin(a) * r2}" stroke="${i % 3 === 0 ? '#3e6380' : '#9ab5c8'}" stroke-width="${i % 3 === 0 ? 3 : 2}" stroke-linecap="round"/>`; }).join('');
    const hAngle = (((h % 12) + m / 60) * 30 - 90) * Math.PI / 180, mAngle = (m * 6 - 90) * Math.PI / 180;
    return `<div class="visual-clock"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="49" fill="#fff" stroke="#71a4c8" stroke-width="4"/><circle cx="60" cy="60" r="43" fill="#f8fcff"/>${marks}<line x1="60" y1="60" x2="${60 + Math.cos(hAngle) * 24}" y2="${60 + Math.sin(hAngle) * 24}" stroke="#214660" stroke-width="5" stroke-linecap="round"/><line x1="60" y1="60" x2="${60 + Math.cos(mAngle) * 34}" y2="${60 + Math.sin(mAngle) * 34}" stroke="#4b9fe0" stroke-width="3.5" stroke-linecap="round"/><circle cx="60" cy="60" r="4" fill="#ffbd42"/></svg></div>`;
  }

  function shapeSvg(shape, dims = [], labels = []) {
    const labelText = labels.map((x, i) => `<text x="${shape === 'rectangle' || shape === 'parallelogram' ? (i === 0 ? 88 : 152) : 95}" y="${i === 0 ? (shape === 'rectangle' ? 48 : 99) : i === 1 ? 89 : 40}" text-anchor="middle">${escapeHtml(x)}</text>`).join('');
    const common = 'fill="#fff" stroke="#4b91c4" stroke-width="4" stroke-linejoin="round"';
    let art = '';
    if (shape === 'circle') art = `<circle cx="95" cy="58" r="43" fill="#e9f6ff" stroke="#4b91c4" stroke-width="4"/><line x1="95" y1="58" x2="135" y2="58" stroke="#f09b2f" stroke-width="3"/><circle cx="95" cy="58" r="3" fill="#f09b2f"/><text x="115" y="51" text-anchor="middle">r</text>`;
    else if (shape === 'square') art = `<rect x="52" y="15" width="86" height="86" rx="2" ${common}/>${labelText}`;
    else if (shape === 'rectangle') art = `<rect x="27" y="24" width="136" height="68" rx="2" ${common}/>${labelText}`;
    else if (shape === 'triangle') art = `<polygon points="95,13 27,100 163,100" ${common}/>${labelText}`;
    else if (shape === 'pentagon') art = `<polygon points="95,12 163,60 138,103 52,103 27,60" ${common}/>`;
    else if (shape === 'hexagon') art = `<polygon points="60,18 130,18 163,60 130,102 60,102 27,60" ${common}/>`;
    else if (shape === 'parallelogram') art = `<polygon points="52,20 169,20 138,95 21,95" ${common}/><line x1="52" y1="20" x2="52" y2="95" stroke="#f0a13a" stroke-width="2" stroke-dasharray="4 3"/><text x="90" y="26" text-anchor="middle">${escapeHtml(labels[0] || '')}</text><text x="34" y="61" text-anchor="middle">${escapeHtml(labels[1] || '')}</text>`;
    else if (shape === 'trapezoid') art = `<polygon points="61,18 129,18 170,98 20,98" ${common}/><line x1="95" y1="18" x2="95" y2="98" stroke="#f0a13a" stroke-width="2" stroke-dasharray="4 3"/><text x="95" y="14" text-anchor="middle">${escapeHtml(labels[0] || '')}</text><text x="95" y="112" text-anchor="middle">${escapeHtml(labels[1] || '')}</text><text x="102" y="62" text-anchor="start">${escapeHtml(labels[2] || '')}</text>`;
    else if (shape === 'sphere') art = `<circle cx="95" cy="58" r="43" fill="#e7f5ff" stroke="#4b91c4" stroke-width="4"/><ellipse cx="95" cy="58" rx="43" ry="15" fill="none" stroke="#8db9d8" stroke-width="2"/><ellipse cx="95" cy="58" rx="18" ry="43" fill="none" stroke="#8db9d8" stroke-width="2"/>`;
    else if (shape === 'cube') art = `<polygon points="52,35 118,35 147,15 81,15" fill="#c8e7fa" stroke="#4b91c4" stroke-width="3"/><polygon points="118,35 147,15 147,75 118,96" fill="#9fd1ef" stroke="#4b91c4" stroke-width="3"/><rect x="52" y="35" width="66" height="61" fill="#eaf6fe" stroke="#4b91c4" stroke-width="3"/><text x="95" y="112" text-anchor="middle">${escapeHtml(labels[0] || '')}</text>`;
    else if (shape === 'cuboid') art = `<polygon points="38,38 130,38 159,18 67,18" fill="#c8e7fa" stroke="#4b91c4" stroke-width="3"/><polygon points="130,38 159,18 159,74 130,94" fill="#9fd1ef" stroke="#4b91c4" stroke-width="3"/><rect x="38" y="38" width="92" height="56" fill="#eaf6fe" stroke="#4b91c4" stroke-width="3"/><text x="82" y="109" text-anchor="middle">${escapeHtml(labels[0] || '')}</text><text x="148" y="61" text-anchor="middle">${escapeHtml(labels[1] || '')}</text><text x="147" y="84" text-anchor="middle">${escapeHtml(labels[2] || '')}</text>`;
    else if (shape === 'cylinder') art = `<ellipse cx="95" cy="105" rx="42" ry="12" fill="#a9d7f2" stroke="#4b91c4" stroke-width="3"/><path d="M53 26v79c0 7 19 12 42 12s42-5 42-12V26" fill="#eaf6fe" stroke="#4b91c4" stroke-width="3"/><ellipse cx="95" cy="26" rx="42" ry="12" fill="#c8e7fa" stroke="#4b91c4" stroke-width="3"/>`;
    else art = `<circle cx="95" cy="58" r="42" ${common}/>`;
    return `<svg class="shape-svg" viewBox="0 0 190 122">${art}</svg>`;
  }

  function barsSvg(v) {
    const max = Math.max(1, ...v.values);
    return `<div class="visual-bars"><div class="bars-title">${escapeHtml(v.title || '')}</div><div class="bars-chart">${v.labels.map((label, i) => `<div class="bar-col"><b>${v.values[i]}</b><i style="--h:${Math.max(12, v.values[i] / max * 76)}%"></i><span>${escapeHtml(label)}</span></div>`).join('')}</div></div>`;
  }

  function lineSvg(v) {
    const max = Math.max(...v.values) + 2, min = Math.max(0, Math.min(...v.values) - 2), span = Math.max(1, max - min);
    const pts = v.values.map((val, i) => [38 + i * (300 / Math.max(1, v.values.length - 1)), 92 - (val - min) / span * 62]);
    return `<div class="visual-line"><div class="bars-title">${escapeHtml(v.title || '')}</div><svg class="line-chart" viewBox="0 0 380 120"><line x1="35" y1="94" x2="350" y2="94" stroke="#c7dbe8" stroke-width="2"/><polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#4b9fe0" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>${pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="5" fill="#fff" stroke="#4b9fe0" stroke-width="3"/><text x="${p[0]}" y="${p[1] - 10}" text-anchor="middle">${v.values[i]}</text><text x="${p[0]}" y="112" text-anchor="middle">${escapeHtml(v.labels[i])}</text>`).join('')}</svg></div>`;
  }

  function pieChart(v) {
    const colors = ['#4b9fe0', '#ffbf4a', '#58bfa1', '#ef7897'];
    let acc = 0; const parts = v.values.map((val, i) => { const start = acc; acc += val; return `${colors[i % colors.length]} ${start}% ${acc}%`; }).join(',');
    return `<div class="visual-pie-wrap"><div class="visual-pie" style="background:conic-gradient(${parts})"></div><div class="pie-legend">${v.labels.map((l, i) => `<span><i style="background:${colors[i % colors.length]}"></i>${escapeHtml(l)} ${v.values[i]}%</span>`).join('')}</div></div>`;
  }

  function fractionBarHtml(parts, filled) {
    return `<div class="visual-fraction"><div class="fraction-bar">${Array.from({ length: parts }, (_, i) => `<i class="${i < filled ? 'filled' : ''}"></i>`).join('')}</div><b style="font-size:20px">${filled}/${parts}</b></div>`;
  }

  function angleSvg(deg) {
    const rad = deg * Math.PI / 180, x2 = 25 + 110 * Math.cos(rad), y2 = 86 - 78 * Math.sin(rad);
    const arcR = 34, a1 = 0, a2 = -rad, sx = 25 + arcR, sy = 86, ex = 25 + arcR * Math.cos(a2), ey = 86 + arcR * Math.sin(a2);
    return `<div class="visual-angle"><svg viewBox="0 0 180 105"><line x1="25" y1="86" x2="150" y2="86" stroke="#4b91c4" stroke-width="4" stroke-linecap="round"/><line x1="25" y1="86" x2="${x2}" y2="${y2}" stroke="#f0a037" stroke-width="4" stroke-linecap="round"/><path d="M ${sx} ${sy} A ${arcR} ${arcR} 0 ${deg > 160 ? 0 : 0} 0 ${ex} ${ey}" fill="none" stroke="#e46f83" stroke-width="3"/><circle cx="25" cy="86" r="4" fill="#395e7a"/><text x="65" y="76" font-size="11" font-weight="800" fill="#cb5f73">${deg}°</text></svg><span>两条边张开的大小就是角的大小</span></div>`;
  }

  function triangleAnglesSvg(a, b) {
    return `<svg class="shape-svg" viewBox="0 0 190 122"><polygon points="95,12 22,103 168,103" fill="#eaf6fe" stroke="#4b91c4" stroke-width="4" stroke-linejoin="round"/><path d="M77 89 Q95 79 113 89" fill="none" stroke="#f0a13a" stroke-width="3"/><text x="70" y="82" text-anchor="middle">${a}°</text><text x="120" y="82" text-anchor="middle">${b}°</text><text x="95" y="50" text-anchor="middle" font-size="14" font-weight="900" fill="#e46f83">?</text></svg>`;
  }

  function dotsTriangle(k) {
    return `<div class="visual-dots" style="width:220px;flex-direction:column;align-items:center;gap:3px">${Array.from({ length: k }, (_, r) => `<div style="display:flex;gap:4px">${Array.from({ length: r + 1 }, () => '<i></i>').join('')}</div>`).join('')}</div>`;
  }

  function squareArray(k) {
    const colors = ['#ffbf4c', '#4b9fe0', '#58bfa1', '#ef7897', '#8a78e6'];
    return `<div class="visual-dots square" style="--k:${k};grid-template-columns:repeat(${k},13px)">${Array.from({ length: k * k }, (_, i) => `<i style="--color:${colors[Math.floor(i / k) % colors.length]}"></i>`).join('')}</div>`;
  }

  function numberLine(v) {
    const values = []; for (let i = v.min; i <= v.max; i += 2) values.push(i);
    const span = v.max - v.min;
    return `<div class="visual-numberline"><div class="numberline-track">${values.map((n) => `<span>${n}</span>`).join('')}${v.marks.map((m) => `<div class="numberline-mark" style="left:${(m - v.min) / span * 100}%">${m}</div>`).join('')}</div></div>`;
  }

  function solidSvg(v) {
    if (v.shape === 'cone') return `<div class="visual-solid"><svg viewBox="0 0 170 120"><ellipse cx="85" cy="95" rx="42" ry="13" fill="#b9dff5" stroke="#4b91c4" stroke-width="3"/><path d="M85 10 L43 95 A42 13 0 0 0 127 95 Z" fill="#eaf6fe" stroke="#4b91c4" stroke-width="3"/><line x1="85" y1="10" x2="85" y2="95" stroke="#f0a13a" stroke-width="2" stroke-dasharray="4 3"/><text x="92" y="57" class="solid-label">高 ${v.h}</text><text x="106" y="106" class="solid-label">r=${v.r}</text></svg></div>`;
    return `<div class="visual-solid"><svg viewBox="0 0 170 120"><ellipse cx="85" cy="96" rx="42" ry="12" fill="#add9f2" stroke="#4b91c4" stroke-width="3"/><path d="M43 26v70c0 7 19 12 42 12s42-5 42-12V26" fill="#eaf6fe" stroke="#4b91c4" stroke-width="3"/><ellipse cx="85" cy="26" rx="42" ry="12" fill="#c7e6f9" stroke="#4b91c4" stroke-width="3"/><line x1="85" y1="26" x2="127" y2="26" stroke="#f0a13a" stroke-width="3"/><line x1="85" y1="26" x2="127" y2="96" stroke="#f0a13a" stroke-width="2" stroke-dasharray="4 3"/><text x="106" y="21" class="solid-label">r=${v.r}</text><text x="132" y="66" class="solid-label">h=${v.h}</text></svg></div>`;
  }

  function rotationSvg(deg) {
    return `<div class="visual-angle"><svg viewBox="0 0 180 105"><circle cx="78" cy="58" r="38" fill="#eef8fe" stroke="#b4d3e8" stroke-width="3"/><path d="M78 20 A38 38 0 0 1 110 39" fill="none" stroke="#f0a13a" stroke-width="6" stroke-linecap="round"/><polygon points="108,29 118,45 101,43" fill="#f0a13a"/><circle cx="78" cy="58" r="5" fill="#4b91c4"/><text x="78" y="74" text-anchor="middle" font-size="11" font-weight="900" fill="#456b88">O</text></svg><span>绕点 O 旋转 ${deg}°</span></div>`;
  }

  function cubesHtml(v) {
    const [rows, cols] = v.grid; const topCount = v.second !== undefined ? v.second : 1;
    const top = Array.from({ length: cols }, (_, i) => `<span class="cube ${i < topCount ? '' : 'empty'}" style="width:24px;height:24px;margin:0 1px;opacity:.92">■</span>`).join('');
    const bottom = Array.from({ length: cols }, () => '<span class="cube">■</span>').join('');
    return `<div class="visual-cubes">${rows > 1 ? `<div class="cube-row">${top}</div>` : ''}<div class="cube-row">${bottom}</div></div>`;
  }

  function arrayHtml(v) {
    if (v.hidden) return `<div style="display:flex;align-items:center;gap:12px;font-size:23px;font-weight:900;color:#3d78a6"><span class="coin-card">${v.rows > 12 ? '多位数' : v.rows}</span><span>×</span><span class="coin-card">${v.cols > 12 ? '多位数' : v.cols}</span><span>=</span><span class="coin-card" style="background:#fff1c9">?</span></div>`;
    const colors = ['#ffbe48', '#ef7272', '#57b9a0', '#559fe0', '#927ae5'];
    return `<div class="visual-array">${Array.from({ length: Math.min(v.rows, 8) }, (_, r) => `<div class="array-row">${Array.from({ length: Math.min(v.cols, 10) }, () => `<i class="array-dot" style="--c:${colors[r % colors.length]}"></i>`).join('')}</div>`).join('')}</div>`;
  }

  function circleSvg(v) {
    return `<div class="visual-solid"><svg viewBox="0 0 170 120"><circle cx="85" cy="60" r="47" fill="#eef8fe" stroke="#4b91c4" stroke-width="4"/>${v.show === 'diameter' ? `<line x1="38" y1="60" x2="132" y2="60" stroke="#f0a13a" stroke-width="3"/><text x="85" y="52" text-anchor="middle" class="solid-label">d = ${v.r * 2}</text>` : `<line x1="85" y1="60" x2="132" y2="60" stroke="#f0a13a" stroke-width="3"/><circle cx="85" cy="60" r="4" fill="#f0a13a"/><text x="109" y="52" text-anchor="middle" class="solid-label">r = ${v.r}</text>`}</svg></div>`;
  }

  function compassHtml() {
    return `<div class="visual-compass"><span>西北</span><span>北</span><span>东北</span><span>西</span><span class="compass-center">A</span><span>东</span><span>西南</span><span>南</span><span>东南</span></div>`;
  }

  // ---------- 朗读 ----------
  function readQuestion() {
    if (!quiz || !('speechSynthesis' in window)) { toast('当前浏览器暂不支持语音朗读'); return; }
    const q = quiz.questions[quiz.index];
    const text = q.kind === 'choice' ? `${q.prompt}。选项：${q.options.map((o, i) => `${CHOICE_KEYS[i]}，${o}`).join('；')}` : q.prompt.replace(/（　）/g, '括号');
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'zh-CN'; utterance.rate = 0.88; utterance.pitch = 1.06;
    window.speechSynthesis.speak(utterance);
    tone(520, 0.06, 'sine', 0.025);
  }

  // ---------- 事件绑定 ----------
  $('#gradePicker').addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-grade]'); if (!btn) return;
    store.settings.grade = Number(btn.dataset.grade); saveStore(); renderHome(); playClick(); tone(480, 0.07, 'sine', 0.025);
  });
  $('#semesterSwitch').addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-semester]'); if (!btn) return;
    store.settings.semester = Number(btn.dataset.semester); saveStore(); renderHome(); playClick();
  });
  $('#textbookSelect').addEventListener('change', (event) => { store.settings.textbook = event.target.value; saveStore(); renderHome(); playClick(); });
  $('#chapterMap').addEventListener('click', (event) => {
    const toggle = event.target.closest('[data-unit-toggle]');
    if (toggle) {
      const id = toggle.dataset.unitToggle;
      if (openUnits.has(id)) openUnits.delete(id); else openUnits.add(id);
      renderHome(); playClick();
      return;
    }
    const btn = event.target.closest('[data-play]'); if (!btn) return;
    if (btn.dataset.locked === 'true' && !store.settings.freeMode) { toast('先完成前面的关卡；也可以开启“自由模式”直接挑战这一关。'); return; }
    const chapter = currentChapters().find((c) => c.id === btn.dataset.play); if (chapter) startChapter(chapter);
  });
  $('#freeModeBtn').addEventListener('click', () => {
    store.settings.freeMode = !store.settings.freeMode; saveStore(); renderHome();
    toast(store.settings.freeMode ? '自由模式已开启，可以挑战任意关卡' : '自由模式已关闭，请按顺序闯关', 'success');
  });
  $('#dailyChallengeBtn').addEventListener('click', () => { initAudio(); startDailyChallenge(); });
  $('#chapterMap').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const card = event.target.closest('[data-chapter]'); if (!card) return;
    event.preventDefault(); const chapter = currentChapters().find((c) => c.id === card.dataset.chapter); if (chapter) startChapter(chapter);
  });

  $('#openMistakesBtn').addEventListener('click', openMistakes);
  $('#openMistakesBtn2').addEventListener('click', openMistakes);
  $('#homeHelpBtn').addEventListener('click', () => { $('body').style.overflow = 'hidden'; $('#helpModal').classList.add('visible'); });
  $$('[data-close]').forEach((btn) => btn.addEventListener('click', () => closeModal(btn.dataset.close)));
  $$('.modal-layer').forEach((layer) => layer.addEventListener('mousedown', (event) => { if (event.target === layer) closeModal(layer.id); }));
  $('#mistakeList').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-remove]'); if (!btn) return;
    store.mistakes = store.mistakes.filter((m) => m.id !== btn.dataset.remove); saveStore(); renderMistakes(); renderHome(); toast('已经掌握，错题已移除', 'success'); playCorrect();
  });
  $('#retryMistakesBtn').addEventListener('click', () => { closeModal('mistakesModal'); startMistakeChallenge(); });

  $('#nextQuestionBtn').addEventListener('click', nextQuestion);
  $('#backToMapBtn').addEventListener('click', exitQuiz);
  $('#speakBtn').addEventListener('click', readQuestion);
  $('#readQuestionBtn').addEventListener('click', readQuestion);
  $('#gameSoundBtn').addEventListener('click', () => {
    soundOn = !soundOn; store.settings.sound = soundOn; saveStore(); $("#gameSoundBtn").classList.toggle('muted', !soundOn);
    if (soundOn) { initAudio(); playClick(); } toast(soundOn ? '音效已开启' : '音效已关闭');
  });
  $('#resultMapBtn').addEventListener('click', exitQuiz);
  $('#resultAgainBtn').addEventListener('click', retryCurrentChallenge);
  $('#resultReviewBtn').addEventListener('click', () => {
    const panel = $('#resultReview'); panel.hidden = !panel.hidden;
    $('#resultReviewBtn').textContent = panel.hidden ? '查看本次解析' : '收起本次解析';
    if (!panel.hidden) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  $('#brandHome').addEventListener('click', (event) => { event.preventDefault(); if (quiz) exitQuiz(); else window.scrollTo({ top: 0, behavior: 'smooth' }); });

  document.addEventListener('keydown', (event) => {
    if ($('#gameView').hidden || !quiz || !$('#resultOverlay').hidden) return;
    if ($('#helpModal').classList.contains('visible') || $('#mistakesModal').classList.contains('visible')) return;
    const q = quiz.questions[quiz.index];
    if (answered) {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); nextQuestion(); }
      return;
    }
    if (q.kind === 'choice' && ['1', '2', '3', '4', 'a', 'b', 'c', 'd', 'A', 'B', 'C', 'D'].includes(event.key)) {
      const idx = /^[1-4]$/.test(event.key) ? Number(event.key) - 1 : event.key.toLowerCase().charCodeAt(0) - 97;
      const btn = $(`.choice-btn[data-choice="${idx}"]`); if (btn) { event.preventDefault(); submitAnswer(q.options[idx], btn); }
    } else if (q.kind === 'input') {
      if (/^\d$/.test(event.key)) { event.preventDefault(); handleKey(event.key); }
      else if (event.key === '.') { event.preventDefault(); handleKey('dot'); }
      else if (event.key === 'Backspace') { event.preventDefault(); handleKey('back'); }
      else if (event.key === 'Enter') { event.preventDefault(); handleKey('submit'); }
    }
  });

  // 首次运行数据检查，然后渲染首页。
  ensureDaily();
  if (!GRADE_META[store.settings.grade]) store.settings.grade = 1;
  if (store.settings.semester !== 2) store.settings.semester = 1;
  if (!TEXTBOOKS.some((b) => b.id === store.settings.textbook)) store.settings.textbook = 'pep';
  renderHome();

  // 可选离线缓存；在 file:// 或旧浏览器中静默跳过。
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
