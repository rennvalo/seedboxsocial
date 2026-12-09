// Show the splash once per browser session; any tap or key skips it.
// It never blocks clicks (pointer-events: none), so the app is usable underneath.
(function () {
  var el = document.getElementById('splash')
  var seen = false
  try { seen = sessionStorage.getItem('sbs.splash') === '1'; sessionStorage.setItem('sbs.splash', '1') } catch (e) {}
  if (seen || /[?&]splash=0\b/.test(location.search)) { el.remove(); return }
  el.hidden = false
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches
  var done = false
  function bye () {
    if (done) return; done = true
    el.classList.add('bye')
    setTimeout(function () { el.remove() }, 600)
    removeEventListener('pointerdown', bye); removeEventListener('keydown', bye)
  }
  addEventListener('pointerdown', bye); addEventListener('keydown', bye)
  setTimeout(bye, reduce ? 700 : 2600)
})()
