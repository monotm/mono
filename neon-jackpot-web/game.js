(() => {
  'use strict';

  const SYMBOLS = [
    { id: 'cherry', icon: '🍒', label: 'CHERRY', weight: 24, payout: 10 },
    { id: 'lemon', icon: '🍋', label: 'LEMON', weight: 22, payout: 5 },
    { id: 'bell', icon: '🔔', label: 'BELL', weight: 17, payout: 15 },
    { id: 'bar', icon: '▰', label: 'BAR', weight: 13, payout: 25 },
    { id: 'diamond', icon: '💎', label: 'DIAMOND', weight: 8, payout: 50 },
    { id: 'seven', icon: '7️⃣', label: 'JACKPOT', weight: 4, payout: 100 },
  ];
  const BET_LEVELS = [1, 2, 5, 10];
  const STORAGE_KEY = 'neon-jackpot-save-v1';
  // Each reel has its own run time and slowdown curve.
  const REEL_DURATIONS = [1220, 1770, 2380];

  const els = {
    credits: document.getElementById('credits'),
    bet: document.getElementById('bet'),
    lastWin: document.getElementById('lastWin'),
    best: document.getElementById('best'),
    message: document.getElementById('message'),
    messagePanel: document.querySelector('.message-panel'),
    spin: document.getElementById('spinButton'),
    betDown: document.getElementById('betDown'),
    betUp: document.getElementById('betUp'),
    coin: document.getElementById('coinButton'),
    sound: document.getElementById('soundToggle'),
    lever: document.getElementById('leverButton'),
    leverStatus: document.getElementById('leverStatus'),
    reels: [0, 1, 2].map((i) => document.querySelector(`#reel${i} .reel-symbol`)),
    reelBoxes: [0, 1, 2].map((i) => document.getElementById(`reel${i}`)),
    flash: document.getElementById('winFlash'),
    jackpot: document.getElementById('jackpotOverlay'),
    jackpotPrize: document.getElementById('jackpotPrize'),
    jackpotClose: document.getElementById('jackpotClose'),
  };

  const saved = loadSave();
  const state = {
    credits: saved.credits,
    best: saved.best,
    betIndex: Math.max(0, BET_LEVELS.indexOf(saved.bet)),
    lastWin: 0,
    spinning: false,
    soundOn: saved.soundOn !== false,
    audio: null,
    spinTimers: [],
    leverTimer: null,
  };

  function loadSave() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {
        credits: Number.isFinite(value.credits) && value.credits >= 0 ? Math.floor(value.credits) : 100,
        best: Number.isFinite(value.best) && value.best >= 0 ? Math.floor(value.best) : 100,
        bet: BET_LEVELS.includes(value.bet) ? value.bet : 1,
        soundOn: value.soundOn !== false,
      };
    } catch (_) {
      return { credits: 100, best: 100, bet: 1, soundOn: true };
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        credits: state.credits,
        best: state.best,
        bet: BET_LEVELS[state.betIndex],
        soundOn: state.soundOn,
      }));
    } catch (_) {
      // Private browsing or storage restrictions: the game still works.
    }
  }

  function render() {
    els.credits.textContent = state.credits.toLocaleString('ko-KR');
    els.bet.textContent = BET_LEVELS[state.betIndex];
    els.lastWin.textContent = state.lastWin.toLocaleString('ko-KR');
    els.best.textContent = state.best.toLocaleString('ko-KR');
    els.betDown.disabled = state.spinning || state.betIndex === 0;
    els.betUp.disabled = state.spinning || state.betIndex === BET_LEVELS.length - 1;
    els.coin.disabled = state.spinning;
    const cannotSpin = state.spinning || state.credits < BET_LEVELS[state.betIndex];
    els.spin.disabled = cannotSpin;
    els.lever.disabled = cannotSpin;
    els.spin.querySelector('.spin-label').textContent = state.spinning ? 'SPIN…' : 'SPIN';
    els.leverStatus.textContent = state.spinning ? 'SPINNING' : (cannotSpin ? 'NO COIN' : 'READY');
    els.sound.setAttribute('aria-pressed', String(state.soundOn));
    els.sound.setAttribute('aria-label', state.soundOn ? '사운드 끄기' : '사운드 켜기');
  }

  function setMessage(text, kind = '') {
    els.message.textContent = text;
    els.messagePanel.classList.remove('win', 'jackpot');
    if (kind) els.messagePanel.classList.add(kind);
  }

  function pickSymbol() {
    const total = SYMBOLS.reduce((sum, item) => sum + item.weight, 0);
    let target = Math.random() * total;
    for (const item of SYMBOLS) {
      target -= item.weight;
      if (target < 0) return item;
    }
    return SYMBOLS[0];
  }

  function getPayout(result) {
    const [a, b, c] = result;
    const bet = BET_LEVELS[state.betIndex];
    if (a.id === b.id && b.id === c.id) {
      return { amount: bet * a.payout, label: a.label, jackpot: a.id === 'seven' };
    }
    const cherries = result.filter((item) => item.id === 'cherry').length;
    if (cherries >= 2) return { amount: bet * 2, label: '2 CHERRIES', jackpot: false };
    return { amount: 0, label: '', jackpot: false };
  }

  function ensureAudio() {
    if (!state.soundOn) return null;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!state.audio) state.audio = new AudioContextClass();
    if (state.audio.state === 'suspended') state.audio.resume().catch(() => {});
    return state.audio;
  }

  function tone(frequency, duration, type = 'sine', volume = 0.045, delay = 0) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  function playStopSound(index) {
    // Different pitches make each independent reel stop easy to hear.
    const notes = [420, 560, 720];
    tone(notes[index], 0.11, 'triangle', 0.05);
    tone(notes[index] * 1.5, 0.055, 'sine', 0.018, 0.035);
  }

  function playWinSound(jackpot) {
    const notes = jackpot
      ? [523, 659, 784, 1047, 1319, 1568, 2093]
      : [523, 659, 784];
    notes.forEach((frequency, i) => tone(frequency, jackpot ? 0.28 : 0.22, 'sine', 0.055, i * (jackpot ? 0.12 : 0.105)));
    if (jackpot) {
      tone(110, 0.55, 'sawtooth', 0.035, 0.02);
      tone(165, 0.7, 'triangle', 0.04, 0.18);
    }
  }

  function playSpinSound() {
    tone(105, 0.17, 'sawtooth', 0.018);
    tone(145, 0.2, 'square', 0.012, 0.16);
  }

  function playLeverSound() {
    tone(175, 0.12, 'square', 0.035);
    tone(92, 0.2, 'sawtooth', 0.025, 0.07);
    tone(330, 0.07, 'triangle', 0.025, 0.2);
  }

  function clearSpinTimers() {
    state.spinTimers.forEach((timer) => window.clearTimeout(timer));
    state.spinTimers = [];
  }

  function triggerFlash() {
    els.flash.classList.remove('active');
    void els.flash.offsetWidth;
    els.flash.classList.add('active');
  }

  function showJackpot(amount) {
    els.jackpotPrize.textContent = `+${amount.toLocaleString('ko-KR')} COINS`;
    els.jackpot.classList.remove('active');
    void els.jackpot.offsetWidth;
    els.jackpot.classList.add('active');
    els.jackpot.setAttribute('aria-hidden', 'false');
    window.setTimeout(() => els.jackpotClose.focus(), 80);
  }

  function hideJackpot() {
    els.jackpot.classList.remove('active');
    els.jackpot.setAttribute('aria-hidden', 'true');
  }

  function finishSpin(result) {
    state.spinning = false;
    const payout = getPayout(result);
    state.lastWin = payout.amount;

    if (payout.amount > 0) {
      state.credits += payout.amount;
      state.best = Math.max(state.best, state.credits);
      const text = payout.jackpot
        ? `MEGA JACKPOT! 777 — ${payout.amount.toLocaleString('ko-KR')} 코인 획득!`
        : `${payout.label} 당첨! +${payout.amount.toLocaleString('ko-KR')} 코인`;
      setMessage(text, payout.jackpot ? 'jackpot' : 'win');
      playWinSound(payout.jackpot);
      triggerFlash();
      if (payout.jackpot) showJackpot(payout.amount);
    } else {
      setMessage(state.credits < BET_LEVELS[state.betIndex]
        ? '코인이 부족합니다. COIN 버튼으로 충전하세요.'
        : '아쉽네요! 다시 도전해 보세요.');
    }
    save();
    render();
  }

  function stopOneReel(index, symbol, onStopped) {
    const reel = els.reelBoxes[index];
    const symbolNode = els.reels[index];
    reel.classList.add('spinning');
    reel.classList.remove('stopped');

    const startedAt = performance.now();
    const duration = REEL_DURATIONS[index];
    let delay = 42 + index * 5;

    function tick() {
      const elapsed = performance.now() - startedAt;
      if (elapsed >= duration) {
        symbolNode.textContent = symbol.icon;
        reel.classList.remove('spinning');
        reel.classList.add('stopped');
        window.setTimeout(() => reel.classList.remove('stopped'), 480);
        playStopSound(index);
        onStopped(index);
        return;
      }

      symbolNode.textContent = pickSymbol().icon;
      const progress = Math.min(1, elapsed / duration);
      // The changing interval creates a visible, individual deceleration.
      delay = 42 + (progress * 130) + (progress > 0.82 ? 28 : 0);
      const timer = window.setTimeout(tick, delay);
      state.spinTimers.push(timer);
    }

    const firstTimer = window.setTimeout(tick, delay);
    state.spinTimers.push(firstTimer);
  }

  function spin() {
    if (state.spinning) return;
    const bet = BET_LEVELS[state.betIndex];
    if (state.credits < bet) {
      setMessage('코인이 부족합니다. COIN 버튼으로 충전하세요.');
      return;
    }

    state.spinning = true;
    state.credits -= bet;
    state.lastWin = 0;
    setMessage('릴이 차례대로 회전하고 있습니다…');
    save();
    render();
    playSpinSound();
    clearSpinTimers();

    const result = [pickSymbol(), pickSymbol(), pickSymbol()];
    let stoppedCount = 0;
    result.forEach((symbol, index) => {
      stopOneReel(index, symbol, () => {
        stoppedCount += 1;
        if (stoppedCount === 3) finishSpin(result);
        else setMessage(`${stoppedCount} / 3 릴 정지 — 결과 확인 중…`);
      });
    });
  }

  function pullLever() {
    if (state.spinning || state.credits < BET_LEVELS[state.betIndex]) return;
    window.clearTimeout(state.leverTimer);
    els.lever.classList.remove('pulled');
    void els.lever.offsetWidth;
    els.lever.classList.add('pulled');
    playLeverSound();
    state.leverTimer = window.setTimeout(() => els.lever.classList.remove('pulled'), 650);
    spin();
  }

  els.spin.addEventListener('click', spin);
  els.lever.addEventListener('click', pullLever);
  els.betDown.addEventListener('click', () => {
    if (state.spinning || state.betIndex <= 0) return;
    state.betIndex -= 1;
    setMessage(`베팅을 ${BET_LEVELS[state.betIndex]} 코인으로 변경했습니다.`);
    save();
    render();
  });
  els.betUp.addEventListener('click', () => {
    if (state.spinning || state.betIndex >= BET_LEVELS.length - 1) return;
    state.betIndex += 1;
    setMessage(`베팅을 ${BET_LEVELS[state.betIndex]} 코인으로 변경했습니다.`);
    save();
    render();
  });
  els.coin.addEventListener('click', () => {
    if (state.spinning) return;
    state.credits += 100;
    state.best = Math.max(state.best, state.credits);
    setMessage('코인 100개를 충전했습니다. 행운을 빕니다!');
    tone(660, 0.12, 'triangle', 0.04);
    tone(880, 0.12, 'triangle', 0.04, 0.11);
    save();
    render();
  });
  els.sound.addEventListener('click', () => {
    state.soundOn = !state.soundOn;
    if (state.soundOn) tone(660, 0.1, 'sine', 0.035);
    save();
    render();
  });
  els.jackpotClose.addEventListener('click', hideJackpot);
  els.jackpot.addEventListener('click', (event) => {
    if (event.target === els.jackpot) hideJackpot();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && els.jackpot.getAttribute('aria-hidden') === 'false') hideJackpot();
  });

  if (state.credits < BET_LEVELS[state.betIndex]) {
    setMessage('COIN 버튼을 눌러 코인을 충전하세요.');
  }
  render();
})();
