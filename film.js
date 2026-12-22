/* The two short animations. A .play link opens its film in a full window and Close, Esc or the Back button
   returns to the page.

   The page holds only the words: a <dialog class="film" data-film="intro|oceans" data-hash="…"> with one
   .cap per step. data-seconds is how long the step lasts, and data-counted shows the energy counter during it.
   The control bar and the signature are added here. The address gets #data-hash while a film is open, so it can
   be linked to directly. The scene itself (shore.js) is fetched only when someone is about to start a film;
   where it can't run, a still picture stands in for it. */
(() => {
  const root = document.documentElement;
  const dialogs = [...document.querySelectorAll('dialog.film')];
  if (!dialogs.length || !dialogs[0].showModal) return;
  root.classList.add('films'); // reveals the .play links

  const TEXT = {
    fi: {
      back: 'Edellinen',
      next: 'Seuraava',
      close: 'Sulje',
      signature: 'Animaatio: Claude Opus 5.6',
      pause: 'Tauko',
      play: 'Jatka',
      again: 'Katso uudelleen',
    },
    en: {
      back: 'Previous',
      next: 'Next',
      close: 'Close',
      signature: 'Animation by Claude Opus 5.6',
      pause: 'Pause',
      play: 'Play',
      again: 'Play again',
    },
  }[root.lang];

  const LAST = 0.7; // the last step stops this far through, on its best view
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches; // no movement: one still view per step
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ---------- the scene, shared by both films ---------- */
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  let scene;
  let lost = false; // the browser took the graphics context away
  let loading;
  const loadScene = () =>
    (loading ||= new Promise((resolve, reject) => {
      if (window.Shore) return resolve();
      const script = document.createElement('script');
      script.src = '/shore.js';
      script.onload = resolve;
      script.onerror = () => {
        loading = null;
        reject();
      };
      document.head.append(script);
    }));
  canvas.addEventListener('webglcontextlost', () => {
    lost = true;
    on?.dialog.classList.add('plain');
  });
  new ResizeObserver(() => {
    if (!on?.ready || !scene || lost) return;
    scene.size();
    paint();
  }).observe(canvas);

  /* ---------- the films ---------- */
  function build(dialog) {
    const caps = [...dialog.querySelectorAll('.cap')];
    const box = dialog.querySelector('.scene');
    box.insertAdjacentHTML(
      'beforeend',
      `
      <p class="by"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 1.5 12.6 7h-1.7l3.2 4.6h-2l3.4 4.9H2.5l3.4-4.9h-2L7.1 7H5.4z"/><path d="m17.5 7.5 3.8 9h-7.6z" opacity=".55"/><path d="M1 20.5q2.75-2.6 5.5 0t5.5 0 5.5 0 5.5 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>${TEXT.signature}</p>
      <p class="said" aria-live="polite"></p>`,
    );
    dialog.insertAdjacentHTML(
      'beforeend',
      `
      <div class="bar">
        <button type="button" class="back" aria-label="${TEXT.back}"></button>
        <button type="button" class="toggle" autofocus></button>
        <button type="button" class="next" aria-label="${TEXT.next}"></button>
        <div class="track" aria-hidden="true">${'<button type="button" tabindex="-1"><i></i></button>'.repeat(caps.length)}</div>
        <button type="button" class="close">${TEXT.close}</button>
      </div>`,
    );
    const film = {
      dialog,
      box,
      caps,
      name: dialog.dataset.film,
      hash: '#' + dialog.dataset.hash,
      seconds: caps.map((cap) => +cap.dataset.seconds),
      last: caps.length - 1,
      end: caps.length - 1 + LAST,
      toggle: dialog.querySelector('.toggle'),
      track: [...dialog.querySelectorAll('.track i')],
      count: dialog.querySelector('.count'),
      said: dialog.querySelector('.said'),
    };
    listen(film);
    return film;
  }

  let on = null; // the film being shown

  // position and view are measured in steps: 2.5 is halfway through the third caption
  const fromStart = () => ({
    position: 0, // where the film is
    view: 0, //     where the picture is; it glides after the position
    clock: 40, //   seconds, for waves and birds
    before: 0, //   when the last frame was drawn
    running: false,
    ready: false, // the scene, or the still picture, is showing
    step: -1, //    the caption being shown
    times: 1, //    the number on the counter
    slow: 0, //     how many slow frames there have been lately
  });
  const step = () => clamp(Math.floor(on.position), 0, on.last);

  function open(film, byLink) {
    const visit = {};
    on = Object.assign(film, fromStart(), { byLink, visit });
    film.dialog.classList.remove('ready', 'plain', 'leaving');
    film.box.prepend(canvas);
    if (!film.dialog.open) film.dialog.showModal();
    showStep();
    showButton();

    const stillHere = () => on === film && film.visit === visit;
    const start = (how) => {
      if (!stillHere()) return;
      film.dialog.classList.add(how);
      film.ready = true;
      film.running = !calm;
      film.before = performance.now();
      if (calm) go(0);
      showButton();
      requestAnimationFrame((ms) => frame(ms, visit));
      setTimeout(() => stillHere() && root.classList.add('film-lock'), 1700); // the page is covered by now
    };
    loadScene()
      .then(() => new Promise((next) => setTimeout(next, 60))) // let the window open before the heavy work
      .then(() => {
        if (lost) throw new Error('no WebGL');
        scene ||= Shore.create(canvas);
        if (!stillHere()) return;
        scene.size();
        scene.draw(film.name, film.view, film.clock);
        start('ready');
      })
      .catch(() => start('plain')); // no WebGL or no script: the still picture and the captions
  }

  function close() {
    const { dialog } = on;
    on = null;
    root.classList.remove('film-lock');
    dialog.classList.add('leaving');
    setTimeout(
      () => {
        if (on?.dialog === dialog) return; // opened again meanwhile
        dialog.close();
        dialog.classList.remove('leaving', 'ready', 'plain');
      },
      calm ? 0 : 350,
    );
  }

  /* ---------- playing ---------- */
  function frame(ms, visit) {
    if (on?.visit !== visit) return;
    requestAnimationFrame((next) => frame(next, visit));
    const passed = Math.min(0.1, (ms - on.before) / 1000);
    on.before = ms;
    if (on.running) {
      const i = step();
      on.position += (passed / on.seconds[i]) * (i === on.last ? LAST : 1);
      if (on.position >= on.end) {
        on.position = on.end;
        on.running = false;
        showButton();
      }
    }
    if (calm) {
      if (on.view !== on.position) {
        on.view = on.position;
        paint();
      }
    } else if (on.running || on.position >= on.end || Math.abs(on.view - on.position) >= 0.002) {
      const gap = on.position - on.view;
      on.view = Math.abs(gap) > 1.3 ? on.position : on.view + gap * (1 - Math.exp(-passed * 6));
      on.clock += passed;
      // on slow devices, trade sharpness for smoothness (before drawing, because resizing clears the canvas)
      on.slow = passed > 0.034 ? on.slow + 1 : Math.max(0, on.slow - 1);
      if (on.slow > 40) {
        scene?.coarser();
        on.slow = 0;
      }
      paint();
    }
    showStep();
  }

  function paint() {
    if (!scene || lost) return;
    const { times, white } = scene.draw(on.name, on.view, on.clock);
    on.dialog.classList.toggle('on-dark', white);
    if (on.count && on.times !== times) {
      on.times = times;
      on.count.firstElementChild.textContent = times.toLocaleString(root.lang) + '×';
    }
  }

  function showStep() {
    on.track.forEach((bar, i) => {
      const length = i === on.last ? LAST : 1;
      bar.style.transform = `scaleX(${clamp((on.position - i) / length, 0, 1)})`;
    });
    const now = on.ready ? step() : -1;
    if (now === on.step) return;
    on.step = now;
    on.caps.forEach((cap, i) => cap.classList.toggle('on', i === now));
    const cap = on.caps[now];
    on.count?.classList.toggle('on', !!cap && 'counted' in cap.dataset && on.dialog.classList.contains('ready'));
    if (cap) on.said.textContent = [...cap.querySelectorAll('h2,p')].map((el) => el.textContent).join(' ');
  }

  function showButton() {
    const state = on.running || (!on.ready && !calm) ? 'pause' : on.position >= on.end ? 'again' : 'play';
    on.toggle.dataset.state = state;
    on.toggle.setAttribute('aria-label', TEXT[state]);
    on.toggle.hidden = calm;
  }

  /* ---------- controls ---------- */
  function go(i) {
    if (!on?.ready) return;
    i = clamp(i, 0, on.last);
    if (!calm && on.position >= on.end) on.running = true; // stepping back from the end plays on
    on.position = on.running ? i + 0.03 : i === on.last ? on.end : i + 0.5;
    showButton();
  }
  const next = () => on && go(step() + 1);
  const back = () => on && go(on.running && on.position - step() > 0.25 ? step() : step() - 1);

  function toggle() {
    if (!on?.ready || calm) return;
    if (on.position >= on.end) {
      on.position = on.view = 0;
      on.running = true;
    } else on.running = !on.running;
    showButton();
  }

  // leaving undoes the address; if a link on the page opened the film, that is what closes it
  function leave() {
    if (!on) return;
    if (on.byLink) return history.back();
    history.replaceState(null, '', location.pathname + location.search);
    close();
  }

  function listen({ dialog, box }) {
    const press = (selector, action) => dialog.querySelector(selector).addEventListener('click', action);
    press('.toggle', toggle);
    press('.next', next);
    press('.back', back);
    press('.close', leave);
    dialog.querySelectorAll('.track button').forEach((part, i) => part.addEventListener('click', () => go(i)));
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      leave();
    });
    dialog.addEventListener('close', () => {
      if (on?.dialog === dialog) leave();
    });

    const KEYS = { ArrowRight: next, ArrowDown: next, PageDown: next, ArrowLeft: back, ArrowUp: back, PageUp: back };
    dialog.addEventListener('keydown', (e) => {
      const action = e.key === ' ' && !e.target.closest('button,a') ? toggle : KEYS[e.key];
      if (!action) return;
      e.preventDefault();
      action();
    });

    // scrolling or swiping moves one step per gesture; a tap pauses
    let scrolled = 0;
    dialog.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const fresh = e.timeStamp - scrolled > 220;
        scrolled = e.timeStamp;
        if (fresh && !e.ctrlKey) ((e.deltaY || e.deltaX) > 0 ? next : back)();
      },
      { passive: false },
    );
    let down = null;
    box.addEventListener('pointerdown', (e) => {
      down = e.target.closest('a') ? null : { x: e.clientX, y: e.clientY };
    });
    box.addEventListener('pointerup', (e) => {
      if (!down) return;
      const x = e.clientX - down.x;
      const y = e.clientY - down.y;
      const moved = Math.abs(x) > Math.abs(y) ? x : y;
      down = null;
      if (Math.abs(moved) > 40) (moved < 0 ? next : back)();
      else if (Math.abs(moved) < 8) toggle();
    });

    // the links at the end leave the film for a section of the page, unfolding it if it is folded
    dialog.querySelectorAll('.cap a').forEach((a) =>
      a.addEventListener('click', (e) => {
        e.preventDefault();
        root.classList.remove('film-lock');
        location.replace(a.hash);
        const section = document.querySelector(a.hash);
        if (section.matches('details')) section.open = true;
      }),
    );
  }

  /* ---------- opening ---------- */
  const films = dialogs.map(build);
  const asked = () => films.find((film) => film.hash === location.hash);
  function follow(byLink) {
    const film = asked();
    if (on && on !== film) close();
    if (film && on !== film) open(film, byLink);
  }
  addEventListener('hashchange', () => follow(true));

  for (const link of document.querySelectorAll('a.play'))
    for (const hint of ['pointerenter', 'touchstart', 'focus'])
      link.addEventListener(hint, () => loadScene().catch(() => {}), { passive: true });

  // arriving on a direct link: open the film over the place on the page it belongs to
  if (asked()) {
    document.querySelector(`a.play[href="${location.hash}"]`)?.scrollIntoView({ block: 'center' });
    follow(false);
  }
})();
