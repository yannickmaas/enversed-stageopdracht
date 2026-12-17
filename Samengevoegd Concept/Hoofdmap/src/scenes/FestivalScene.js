/*
 * Festivalcrew – Phaser scene of the playing field.
 * The scene runs the game loop: every frame it calls FC_ENGINE.tick(dt) (game rules + drawing in the canvas
 * `view` from src/game/festival.js) and shows that canvas as a Phaser texture. The game rules stay separate from Phaser,
 * so the simulation and the tests (window.__fc) also work without the scene.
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
