/*
 * Festivalcrew – start van Phaser.
 * Phaser 3.90.0 staat lokaal in lib/phaser.min.js, dus het spel werkt ook zonder internet (Experience Center).
 * Invoer van Phaser staat uit: touch en muis worden afgehandeld in src/game/festival.js, de blokken in src/camera/camera.js.
 */
(() => {
  const E = window.FC_ENGINE;
  const start = () =>
    new Phaser.Game({
      type: Phaser.CANVAS,
      canvas: document.getElementById('c'),
      width: E.W,
      height: E.H,
      backgroundColor: '#2B1E4A',
      banner: false,
      scale: { mode: Phaser.Scale.NONE },
      input: { keyboard: false, mouse: false, touch: false, gamepad: false },
      audio: { noAudio: true },
      render: { antialias: true },
      fps: { target: 60 },
      scene: [window.makeFestivalScene()],
    });
  if (!window.Phaser) {
    document
      .getElementById('stage')
      .insertAdjacentHTML(
        'beforeend',
        '<p style="position:absolute;inset:auto 0 45%;text-align:center;font-weight:800">Phaser kon niet laden: controleer lib/phaser.min.js.</p>',
      );
    return;
  }
  // the field contains text: wait (briefly) for the font, then start
  const fonts = document.fonts
    ? Promise.race([
        Promise.all(['800 20px "Baloo 2"', '700 20px "Baloo 2"', '500 20px "Baloo 2"'].map((f) => document.fonts.load(f))),
        new Promise((r) => setTimeout(r, 1500)),
      ])
    : Promise.resolve();
  fonts.catch(() => {}).then(start);
})();
