// Lasai homepage animations. Everything is decorative and switches off with "reduce motion".
(function () {
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  // Split headings into words for a staggered reveal
  document.querySelectorAll('[data-split]').forEach(function (el) {
    var html = '';
    var i = 0;
    el.childNodes.forEach(function (node) {
      var text = node.textContent;
      var words = text.split(/(\s+)/);
      var inner = words.map(function (w) {
        if (!w.trim()) return w;
        return '<span class="w" style="transition-delay:' + (i++ * 0.06).toFixed(2) + 's">' + w.replace(/</g, '&lt;') + '</span>';
      }).join('');
      if (node.nodeType === 1) html += '<span class="' + node.className + '">' + inner + '</span>';
      else html += inner;
    });
    el.setAttribute('aria-label', el.textContent);
    el.innerHTML = html;
    el.classList.add('split');
  });

  // Reveal on scroll
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
  }, { threshold: 0.15, rootMargin: '0px 0px -8% 0px' });
  document.querySelectorAll('.reveal, .split').forEach(function (el) { io.observe(el); });

  // Nav + progress + parallax blobs
  var nav = document.getElementById('nav');
  var bar = document.getElementById('progress');
  var blobs = document.querySelectorAll('.blob');
  var settlePin = document.getElementById('settlePin');
  var settlePath = document.getElementById('settlePath');
  var settleDot = document.getElementById('settleDot');

  // Shaky line that settles as you scroll: amplitude goes from big to zero
  function settleD(p) {
    var pts = [];
    var n = 220;
    for (var k = 0; k <= n; k++) {
      var x = 40 + (900 * k) / n;
      var fade = Math.max(0, 1 - k / n * 1.15);
      var amp = 70 * (1 - p) * fade + 4 * (1 - p);
      var y = 100 + amp * Math.sin(k * 0.55) * (0.6 + 0.4 * Math.sin(k * 0.13));
      pts.push((k ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1));
    }
    return pts.join(' ');
  }

  function onScroll() {
    var y = window.scrollY;
    var max = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = 'scaleX(' + (max > 0 ? y / max : 0) + ')';
    nav.classList.toggle('scrolled', y > 20);
    if (!reduce.matches) {
      blobs.forEach(function (b) { b.style.transform = 'translateY(' + (y * Number(b.dataset.speed)) + 'px)'; });
    }
    if (settlePin) {
      var r = settlePin.getBoundingClientRect();
      var p = reduce.matches ? 1 : Math.min(1, Math.max(0, -r.top / (r.height - innerHeight)));
      settlePath.setAttribute('d', settleD(p));
      settleDot.setAttribute('r', String(10 + 8 * p));
    }
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  onScroll();

  // Feature steps switch the phone screen
  var steps = document.querySelectorAll('.step');
  var stepIO = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (!e.isIntersecting) return;
      steps.forEach(function (s) { s.classList.toggle('active', s === e.target); });
      var id = e.target.dataset.screen;
      document.querySelectorAll('.stage-wrap .ui').forEach(function (u) { u.classList.toggle('on', u.id === id); });
    });
  }, { rootMargin: '-45% 0px -45% 0px' });
  steps.forEach(function (s) { stepIO.observe(s); });
  if (steps[0]) steps[0].classList.add('active');

  // Gentle 3D tilt on the hero phone
  var phone = document.getElementById('heroPhone');
  var stage = phone && phone.parentElement;
  if (stage) {
    stage.addEventListener('mousemove', function (ev) {
      if (reduce.matches) return;
      var r = stage.getBoundingClientRect();
      var x = (ev.clientX - r.left) / r.width - 0.5;
      var yy = (ev.clientY - r.top) / r.height - 0.5;
      phone.style.transform = 'rotateY(' + (x * 14) + 'deg) rotateX(' + (-yy * 10) + 'deg)';
    });
    stage.addEventListener('mouseleave', function () { phone.style.transform = ''; });
  }
  // Tilt + glow follow on showcase cards
  document.querySelectorAll('[data-tilt]').forEach(function (card) {
    card.addEventListener('mousemove', function (ev) {
      if (reduce.matches) return;
      var r = card.getBoundingClientRect();
      var x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
      card.style.setProperty('--mx', (x * 100) + '%'); card.style.setProperty('--my', (y * 100) + '%');
      card.style.transform = 'perspective(900px) rotateY(' + ((x - .5) * 8) + 'deg) rotateX(' + ((.5 - y) * 6) + 'deg) translateY(-4px)';
    });
    card.addEventListener('mouseleave', function () { card.style.transform = ''; });
  });
})();
