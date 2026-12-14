/*
 * Festivalcrew – Phaser-scene van het speelveld.
 * De scene draait de gameloop: elke frame roept hij FC_ENGINE.tick(dt) aan (spelregels + tekenen in het canvas
 * `view` uit src/game/festival.js) en laat dat canvas zien als Phaser-texture. De spelregels zelf blijven los van Phaser,
 * zodat de simulatie en de tests (window.__fc) ook zonder scene werken.
 */
window.makeFestivalScene = () =>
  class FestivalScene extends Phaser.Scene {
    constructor() {
      super('Festival');
    }
    create() {
      const E = window.FC_ENGINE;
      // keep the page's own CSS sizing of the playing field (Phaser sets a fixed size in px)
      this.game.canvas.style.width = '';
      this.game.canvas.style.height = '';
      this.fieldTex = this.textures.addCanvas('veld', E.view);
      this.add.image(0, 0, 'veld').setOrigin(0, 0);
    }
    update(time, delta) {
      window.FC_ENGINE.tick(delta / 1000);
      this.fieldTex.refresh();
    }
  };
