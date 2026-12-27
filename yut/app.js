'use strict';

(() => {
  const LABELS = ['도', '개', '걸', '윷', '모', '빽도'];
  const MOVES = [
    '1칸 이동',
    '2칸 이동',
    '3칸 이동',
    '4칸 이동 + 한 번 더',
    '5칸 이동 + 한 번 더',
    '1칸 뒤로'
  ];
  const COLORS = [
    [120, 180, 255], // 도
    [120, 220, 150], // 개
    [255, 220, 100], // 걸
    [255, 160, 80],  // 윷
    [255, 110, 110], // 모
    [190, 150, 255]  // 빽도
  ];
  // 원본 Rust 소스의 가중치를 그대로 사용합니다.
  const PROB_REAL = [12, 35, 35, 13, 2, 3];
  const PROB_FAIR = [3, 6, 4, 1, 1, 1];
  const SPIN_DURATION_MS = 2000;
  const FULL_TURNS = 5;
  const JACKPOT_DURATION_MS = 1450;

  const canvas = document.getElementById('wheel');
  const ctx = canvas.getContext('2d');
  const throwButton = document.getElementById('throw-button');
  const realButton = document.getElementById('real-mode');
  const fairButton = document.getElementById('fair-mode');
  const resultLabel = document.getElementById('result-label');
  const resultMove = document.getElementById('result-move');
  const hint = document.getElementById('wheel-hint');
  const modeDescription = document.getElementById('mode-description');
  const soundButton = document.getElementById('sound-button');
  const soundIcon = document.getElementById('sound-icon');
  const soundText = document.getElementById('sound-text');
  const resultPanel = document.querySelector('.result-panel');

  let fair = false;
  let soundEnabled = true;
  let spinning = false;
  let rotation = 0;
  let result = null;
  let animationFrame = null;
  let jackpotActive = false;
  let jackpotStartedAt = 0;
  let geometry = { cx: 0, cy: 0, outer: 0, hub: 0, scale: 1 };
  let audioContext = null;

  function randomBelow(limit) {
    // Web Crypto 난수를 사용하고 modulo 편향을 제거합니다.
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      const range = 0x100000000;
      const ceiling = Math.floor(range / limit) * limit;
      const word = new Uint32Array(1);
      let value;
      do {
        window.crypto.getRandomValues(word);
        value = word[0];
      } while (value >= ceiling);
      return value % limit;
    }
    return Math.floor(Math.random() * limit);
  }

  function pickWeighted() {
    const weights = fair ? PROB_FAIR : PROB_REAL;
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let pick = randomBelow(total);
    for (let index = 0; index < weights.length; index += 1) {
      if (pick < weights[index]) return index;
      pick -= weights[index];
    }
    return 0;
  }

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const outer = Math.max(95, Math.min(width * 0.43, (height - 112) / 2));
    const hub = outer * 0.272;
    geometry = {
      cx: width / 2,
      cy: Math.max(outer + 39, height / 2 - 26),
      outer,
      hub,
      scale: Math.max(0.72, Math.min(1.12, outer / 250))
    };
    draw();
  }

  function draw(now = performance.now()) {
    const { cx, cy, outer, hub, scale } = geometry;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    ctx.clearRect(0, 0, width, height);

    // 은은한 중앙 조명으로 원형 돌림판을 배경에서 분리합니다.
    const backdrop = ctx.createRadialGradient(cx, cy, outer * 0.12, cx, cy, outer * 1.55);
    backdrop.addColorStop(0, '#171717');
    backdrop.addColorStop(0.7, '#090909');
    backdrop.addColorStop(1, '#000000');
    ctx.fillStyle = backdrop;
    ctx.fillRect(0, 0, width, height);

    // 윷·모 당첨 시 원형 룰렛 본체가 위아래로 튀고 좌우로 흔들립니다.
    // 포인터는 화면에 고정해 결과 위치를 계속 가리키도록 합니다.
    let celebrationProgress = 0;
    let bounceY = 0;
    let shakeX = 0;
    let shakeAngle = 0;
    let wheelScale = 1;
    if (jackpotActive) {
      celebrationProgress = Math.min(1, Math.max(0, (now - jackpotStartedAt) / JACKPOT_DURATION_MS));
      const decay = Math.exp(-celebrationProgress * 4.1);
      const bounceWave = Math.abs(Math.sin(celebrationProgress * Math.PI * 4.8));
      bounceY = -bounceWave * 23 * scale * decay;
      shakeX = Math.sin(celebrationProgress * Math.PI * 18) * 4.5 * scale * decay;
      shakeAngle = Math.sin(celebrationProgress * Math.PI * 15) * (2.2 * Math.PI / 180) * decay;
      wheelScale = 1 + bounceWave * 0.028 * decay;
    }

    // 원형 휠, 외곽 링, 중앙 허브에만 당첨 바운스 변환을 적용합니다.
    ctx.save();
    ctx.translate(cx + shakeX, cy + bounceY);
    ctx.rotate(shakeAngle);
    ctx.scale(wheelScale, wheelScale);
    ctx.translate(-cx, -cy);

    // 바깥 그림자와 금속 테두리
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = 24 * scale;
    ctx.shadowOffsetY = 9 * scale;
    ctx.beginPath();
    ctx.arc(cx, cy, outer + 7 * scale, 0, Math.PI * 2);
    const rim = ctx.createLinearGradient(cx - outer, cy - outer, cx + outer, cy + outer);
    rim.addColorStop(0, '#fff0a8');
    rim.addColorStop(0.22, '#a77a25');
    rim.addColorStop(0.5, '#f8d875');
    rim.addColorStop(0.78, '#8c641d');
    rim.addColorStop(1, '#f7df91');
    ctx.fillStyle = rim;
    ctx.fill();
    ctx.restore();

    // 6개의 동일한 원형 부채꼴 섹터
    for (let index = 0; index < 6; index += 1) {
      const centerAngle = rotation + index * 60;
      const centerRad = centerAngle * Math.PI / 180;
      const leftRad = (centerAngle - 30) * Math.PI / 180;
      const rightRad = (centerAngle + 30) * Math.PI / 180;
      const winningSector = !spinning && result === index;
      const [red, green, blue] = winningSector ? [215, 175, 255] : COLORS[index]; // 밝은 보라색 당첨 강조
      const radius = outer - 2 * scale;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, leftRad, rightRad);
      ctx.closePath();

      const sectorGradient = ctx.createRadialGradient(
        cx - radius * 0.18, cy - radius * 0.22, radius * 0.05,
        cx, cy, radius * 1.08
      );
      sectorGradient.addColorStop(0, `rgb(${Math.min(255, red + 28)} ${Math.min(255, green + 28)} ${Math.min(255, blue + 28)})`);
      sectorGradient.addColorStop(0.72, `rgb(${red} ${green} ${blue})`);
      sectorGradient.addColorStop(1, `rgb(${Math.max(0, red - 38)} ${Math.max(0, green - 38)} ${Math.max(0, blue - 38)})`);
      ctx.fillStyle = sectorGradient;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 2 * scale;
      ctx.stroke();

      // 각 섹터 중앙에 항상 똑바로 보이는 결과 글자
      const labelRadius = radius * 0.64;
      const labelX = cx + labelRadius * Math.cos(centerRad);
      const labelY = cy + labelRadius * Math.sin(centerRad);
      ctx.save();
      ctx.fillStyle = '#151515';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${Math.max(27, 43.5 * scale)}px system-ui, sans-serif`; // 기존 결과 글자 크기의 1.5배
      ctx.shadowColor = 'rgba(255, 255, 255, 0.35)';
      ctx.shadowBlur = 2 * scale;
      ctx.fillText(LABELS[index], labelX, labelY);
      ctx.restore();
    }

    // 외곽 원형 라인과 10도 단위 눈금
    ctx.beginPath();
    ctx.arc(cx, cy, outer - 1 * scale, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 2 * scale;
    ctx.stroke();

    for (let tick = 0; tick < 36; tick += 1) {
      const angle = (rotation + tick * 10 - 90) * Math.PI / 180;
      const major = tick % 6 === 0;
      const innerRadius = outer + (major ? 0 : 2.5 * scale);
      const outerRadius = outer + (major ? 7 : 5) * scale;
      ctx.beginPath();
      ctx.moveTo(cx + innerRadius * Math.cos(angle), cy + innerRadius * Math.sin(angle));
      ctx.lineTo(cx + outerRadius * Math.cos(angle), cy + outerRadius * Math.sin(angle));
      ctx.strokeStyle = major ? '#fff0b0' : 'rgba(255, 255, 255, 0.5)';
      ctx.lineWidth = (major ? 2 : 1) * scale;
      ctx.stroke();
    }

    // 중앙 원형 던지기 버튼
    const hubGradient = ctx.createRadialGradient(cx - hub * 0.28, cy - hub * 0.35, hub * 0.08, cx, cy, hub * 1.2);
    hubGradient.addColorStop(0, '#444444');
    hubGradient.addColorStop(0.55, '#171717');
    hubGradient.addColorStop(1, '#050505');
    ctx.beginPath();
    ctx.arc(cx, cy, hub, 0, Math.PI * 2);
    ctx.fillStyle = hubGradient;
    ctx.fill();
    ctx.strokeStyle = '#fff0b0';
    ctx.lineWidth = 3 * scale;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, hub - 6 * scale, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1 * scale;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.max(15, 22 * scale)}px system-ui, sans-serif`;
    ctx.fillText('SPACE', cx, cy - 10 * scale);
    ctx.font = `700 ${Math.max(14, 20 * scale)}px system-ui, sans-serif`;
    ctx.fillText('던지기', cx, cy + 17 * scale);
    ctx.restore();

    // 윷·모 당첨 시 바깥으로 퍼지는 금빛 스파크
    if (jackpotActive && celebrationProgress < 1) {
      const alpha = 1 - celebrationProgress;
      ctx.save();
      ctx.globalAlpha = alpha;
      for (let index = 0; index < 18; index += 1) {
        const angle = (index * 20 + celebrationProgress * 13) * Math.PI / 180;
        const radius = outer + 12 + celebrationProgress * 42;
        const x = cx + Math.cos(angle) * radius;
        const y = cy + Math.sin(angle) * radius + bounceY * 0.25;
        const size = 2 + (index % 4) * 0.8;
        ctx.fillStyle = index % 2 === 0 ? '#fff36a' : '#ffffff';
        ctx.beginPath();
        ctx.arc(x, y, size * alpha, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 화면 위쪽에 고정된 아래 방향 포인터
    ctx.save();
    ctx.shadowColor = 'rgba(255, 225, 80, 0.65)';
    ctx.shadowBlur = 12 * scale;
    ctx.beginPath();
    ctx.moveTo(cx - 17 * scale, cy - outer - 34 * scale);
    ctx.lineTo(cx + 17 * scale, cy - outer - 34 * scale);
    ctx.lineTo(cx, cy - outer - 3 * scale);
    ctx.closePath();
    const pointerGradient = ctx.createLinearGradient(cx, cy - outer - 34 * scale, cx, cy - outer - 3 * scale);
    pointerGradient.addColorStop(0, '#fff8b0');
    pointerGradient.addColorStop(1, '#ffcf00');
    ctx.fillStyle = pointerGradient;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2 * scale;
    ctx.stroke();
    ctx.restore();
  }

  function getAudioContext() {
    if (!soundEnabled) return null;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!audioContext) audioContext = new AudioContextClass();
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
    return audioContext;
  }

  function playTone(frequency, startTime, duration, volume = 0.055, type = 'sine') {
    const audio = getAudioContext();
    if (!audio) return;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, startTime);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(volume, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start(startTime);
    oscillator.stop(startTime + duration + 0.02);
  }

  function playThrowSound() {
    const audio = getAudioContext();
    if (!audio) return;
    const now = audio.currentTime;
    playTone(260, now, 0.18, 0.035, 'triangle');
    playTone(150, now + 0.08, 0.22, 0.025, 'sine');
  }

  // 포인터를 지나는 60도 경계마다 짧은 기계식 클릭음을 재생합니다.
  // 회전이 빨라지거나 느려지는 속도에 맞춰 클릭 간격도 자연스럽게 변합니다.
  function playSpinTick() {
    const audio = getAudioContext();
    if (!audio) return;

    const now = audio.currentTime;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'square';
    oscillator.frequency.setValueAtTime(1180, now);
    oscillator.frequency.exponentialRampToValueAtTime(520, now + 0.026);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.022, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.045);
  }

  function playResultSound(index) {
    if (!soundEnabled) return;
    const audio = getAudioContext();
    if (!audio) return;
    const now = audio.currentTime;
    if (index === 3 || index === 4) {
      // 윷·모 전용 당첨 팡파르
      const notes = index === 3 ? [659, 784, 988, 1318] : [784, 988, 1175, 1568];
      notes.forEach((frequency, noteIndex) => {
        playTone(frequency, now + noteIndex * 0.105, 0.31, 0.065, 'triangle');
      });
      playTone(notes[3] * 0.5, now + 0.13, 0.48, 0.035, 'sine');
      return;
    }
    const frequencies = [440, 494, 523, 587, 659, 392];
    playTone(frequencies[index], now, 0.26, 0.065, 'sine');
  }

  function startJackpotAnimation() {
    jackpotActive = true;
    jackpotStartedAt = performance.now();
    resultPanel.classList.remove('jackpot');
    // 애니메이션을 매번 처음부터 재생
    void resultPanel.offsetWidth;
    resultPanel.classList.add('jackpot');
    throwButton.disabled = true;
    throwButton.querySelector('span:last-child').textContent = '당첨!';
    hint.textContent = '축하합니다! 윷·모 당첨!';

    const animate = (now) => {
      if (!jackpotActive) return;
      draw(now);
      if (now - jackpotStartedAt >= JACKPOT_DURATION_MS) {
        jackpotActive = false;
        resultPanel.classList.remove('jackpot');
        throwButton.disabled = false;
        throwButton.querySelector('span:last-child').innerHTML = '던지기 <kbd>SPACE</kbd>';
        hint.textContent = 'SPACE 또는 가운데를 눌러 던지세요';
        animationFrame = null;
        draw();
        return;
      }
      animationFrame = requestAnimationFrame(animate);
    };
    animationFrame = requestAnimationFrame(animate);
  }

  function updateMode() {
    realButton.classList.toggle('active', !fair);
    fairButton.classList.toggle('active', fair);
    realButton.setAttribute('aria-pressed', String(!fair));
    fairButton.setAttribute('aria-pressed', String(fair));
    modeDescription.textContent = fair ? '공평 50% 확률' : '실제 윷 확률';
  }

  function setSpinningUi(value) {
    throwButton.disabled = value;
    throwButton.querySelector('span:last-child').textContent = value ? '돌아가는 중...' : '던지기';
    hint.textContent = value ? '돌아가는 중...' : 'SPACE 또는 가운데를 눌러 던지세요';
    if (value) {
      resultLabel.textContent = '돌아가는 중...';
      resultMove.textContent = '결과를 기다려 주세요';
    }
  }

  function spin() {
    if (spinning || jackpotActive) return;
    spinning = true;
    const chosen = pickWeighted();
    const startRotation = rotation;
    const desired = ((-90 - chosen * 60) % 360 + 360) % 360;
    const currentMod = ((rotation % 360) + 360) % 360;
    const delta = (desired - currentMod + 360) % 360;
    const targetRotation = rotation + FULL_TURNS * 360 + delta;
    const startedAt = performance.now();
    let lastTickBoundary = Math.floor(startRotation / 60);

    setSpinningUi(true);
    draw();
    playThrowSound();

    if (animationFrame !== null) cancelAnimationFrame(animationFrame);
    const tick = (now) => {
      const elapsed = Math.min(1, (now - startedAt) / SPIN_DURATION_MS);
      const eased = 1 - Math.pow(1 - elapsed, 4);
      rotation = startRotation + (targetRotation - startRotation) * eased;

      // 룰렛의 섹터 경계가 고정 포인터를 통과할 때마다 틱 소리를 냅니다.
      const tickBoundary = Math.floor(rotation / 60);
      if (tickBoundary > lastTickBoundary) {
        // 프레임이 잠시 멈췄더라도 한 프레임에서 소리가 몰리지 않도록 한 번만 재생합니다.
        playSpinTick();
        lastTickBoundary = tickBoundary;
      }

      if (elapsed >= 1) {
        rotation = ((targetRotation % 360) + 360) % 360;
        spinning = false;
        result = chosen;
        setSpinningUi(false);
        resultLabel.textContent = `${LABELS[chosen]}!`;
        resultMove.textContent = MOVES[chosen];
        throwButton.querySelector('span:last-child').innerHTML = '던지기 <kbd>SPACE</kbd>';
        playResultSound(chosen);
        animationFrame = null;
        if (chosen === 3 || chosen === 4) startJackpotAnimation();
      } else {
        animationFrame = requestAnimationFrame(tick);
      }
      draw();
    };
    animationFrame = requestAnimationFrame(tick);
  }

  function toggleSound() {
    soundEnabled = !soundEnabled;
    soundButton.setAttribute('aria-pressed', String(soundEnabled));
    soundIcon.textContent = soundEnabled ? '♫' : '♪̸';
    soundText.textContent = soundEnabled ? '효과음 켜짐' : '효과음 꺼짐';
    if (soundEnabled) getAudioContext();
  }

  realButton.addEventListener('click', () => {
    if (spinning || !fair) return;
    fair = false;
    updateMode();
  });
  fairButton.addEventListener('click', () => {
    if (spinning || fair) return;
    fair = true;
    updateMode();
  });
  throwButton.addEventListener('click', spin);
  soundButton.addEventListener('click', toggleSound);

  canvas.addEventListener('click', (event) => {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const dx = x - geometry.cx;
    const dy = y - geometry.cy;
    if (dx * dx + dy * dy <= geometry.hub * geometry.hub) spin();
  });

  window.addEventListener('keydown', (event) => {
    if (event.code === 'Space' && !event.repeat) {
      event.preventDefault();
      spin();
    }
  });
  window.addEventListener('resize', resizeCanvas, { passive: true });
  if ('ResizeObserver' in window) {
    new ResizeObserver(resizeCanvas).observe(canvas);
  }

  updateMode();
  resizeCanvas();
})();
