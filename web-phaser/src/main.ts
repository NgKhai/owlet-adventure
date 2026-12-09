import Phaser from 'phaser';
import { audioVolume } from './audio.ts';
import { isEntityInWater } from './collision.ts';
import { readLevel, type LevelData } from './level.ts';
import { Enemy, checkEnemyHit, type EnemyHooks } from './enemy.ts';
import { ObjectManager, objectDrawDepth, type GameObject, type Projectile } from './objects.ts';
import { DialogueEffects, type DialogueEffect, Rain, ShipMotion } from './effects.ts';
import { Player, type PlayerHooks } from './player.ts';
import { MouseClicks, cameraOffset, canHandleClick, canHandleKey, centerOffset, containsRect, gameCoordinate, javaFillRect, spriteTopEdge, updatePlaying, type PlayingOverlay, type PlayingSteps } from './playing.ts';
import { javaImageSample, shouldBiasImageAxis, shouldRaiseImageAxis, splitImageAxis } from './imageSampling.ts';
import { drawRegistrationArt, setAccountMenuVisible } from './registration.ts';

const WIDTH = 1664;
const HEIGHT = 896;
const ASSET = import.meta.env.BASE_URL;

type Tree = { x: number; y: number; type: number; tick: number; frame: number; image: Phaser.GameObjects.Image; edge?: Phaser.GameObjects.Image };

type RasterSource = { pixels: Uint32Array; stride: number };
type RasterTexture = { texture: Phaser.Textures.CanvasTexture; key: string };
const CREDITS_SOURCES = { credits_list: 'credits_list', player: 'player_sprites', crabby: 'crabby_sprite', pinkstar: 'pinkstar_atlas', shark: 'shark_atlas' };

class GameScene extends Phaser.Scene {
  private mode: 'menu' | 'playing' | 'options' | 'credits' = 'menu';
  private menuItems: Phaser.GameObjects.GameObject[] = [];
  private menuBackground?: Phaser.GameObjects.Image;
  private menuBackgroundPixels?: RasterSource;
  private rasterTextures = new Map<string, RasterTexture>();
  private buttonGeometry = new WeakMap<Phaser.GameObjects.Image, { texture: string; bounds: Phaser.Geom.Rectangle; raster: string }>();
  private uiRasterSources = new Map<string, RasterSource>();
  private uiRasters = new Map<Phaser.GameObjects.Image, Phaser.GameObjects.Image>();
  private level!: LevelData;
  private character!: Player;
  private playerImage!: Phaser.GameObjects.Image;
  private shipTopEdge!: Phaser.GameObjects.Image;
  private worldItems: Phaser.GameObjects.GameObject[] = [];
  private water: Phaser.GameObjects.Image[] = [];
  private bigClouds: Phaser.GameObjects.Image[] = [];
  private smallClouds: Phaser.GameObjects.Image[] = [];
  private smallCloudPositions = Array.from({ length: 8 }, () => 180 + Math.floor(Math.random() * 200));
  private ship!: Phaser.GameObjects.Image;
  private shipMotion = new ShipMotion();
  private drawShip = true;
  private waterTick = 0;
  private waterFrame = 0;
  private offset = 0;
  private tileSamplingKey = '';
  private waterEdgeKey = '';
  private waterTopEdgeKey = '';
  private waterTopEdges = new Map<Phaser.GameObjects.Image, Phaser.GameObjects.Image[]>();
  private waterHorizontalEdgeKey = '';
  private waterHorizontalEdges = new Map<Phaser.GameObjects.Image, Phaser.GameObjects.Image>();
  private tileEdgeKey = '';
  private orderedTileEdgeKey = '';
  private verticalTileEdgeKey = '';
  private verticalTileEdges = new Map<Phaser.GameObjects.Image, Phaser.GameObjects.Image[]>();
  private verticalCroppedStarts = new Set<Phaser.GameObjects.Image>();
  private orderedTileEdges = new Map<Phaser.GameObjects.Image, Phaser.GameObjects.Image[]>();
  private croppedTileStarts = new Set<Phaser.GameObjects.Image>();
  private tileEdges = new Map<Phaser.GameObjects.Image, Phaser.GameObjects.Image>();
  private waterEdges = new Map<Phaser.GameObjects.Image, Phaser.GameObjects.Image>();
  private tilePieces = new Map<Phaser.GameObjects.Image, Phaser.GameObjects.Image[]>();
  private accumulated = 0;
  private lastFrameTime?: number;
  private enemies: { enemy: Enemy; image: Phaser.GameObjects.Image }[] = [];
  private enemyLevels = new Map<number, Enemy[]>();
  private objectLevels = new Map<number, ObjectManager>();
  private treeLevels = new Map<number, Tree[]>();
  private healthBar!: Phaser.GameObjects.Rectangle;
  private powerBar!: Phaser.GameObjects.Rectangle;
  private statusBar!: Phaser.GameObjects.Image;
  private objects!: ObjectManager;
  private objectImages = new Map<GameObject | Projectile, Phaser.GameObjects.Image>();
  private trees: Tree[] = [];
  private playerSpawn?: { x: number; y: number };
  private levelIndex = 0;
  private playerDying = false;
  private overlay: PlayingOverlay = 'none';
  private overlayItems: Phaser.GameObjects.GameObject[] = [];
  private musicMuted = false;
  private effectsMuted = false;
  private audioPressed = [false, false, false];
  private audioHover = [false, false, false];
  private buttonPressed = new Map<string, boolean>();
  private buttonHover = new Map<string, boolean>();
  private volume = 0.5;
  private sliderValue = 0;
  private volumeX = 833;
  private song?: Phaser.Sound.WebAudioSound | Phaser.Sound.HTML5AudioSound;
  private effects = new Map<string, Phaser.Sound.WebAudioSound | Phaser.Sound.HTML5AudioSound>();
  private creditsImage?: Phaser.GameObjects.Image;
  private creditsEntities: Phaser.GameObjects.Image[] = [];
  private creditsOffset = 0;
  private creditsTick = 0;
  private rain = new Rain();
  private drawRain = false;
  private rainImages: Phaser.GameObjects.Image[] = [];
  private dialogue = new DialogueEffects();
  private dialogueImages = new Map<DialogueEffect, Phaser.GameObjects.Image>();
  private playingSteps: PlayingSteps = {
    dialogue: () => this.dialogue.update(),
    rain: () => this.rain.update(this.offset),
    level: () => { if (++this.waterTick >= 40) { this.waterTick = 0; this.waterFrame = (this.waterFrame + 1) % 4; } },
    objects: () => {
      for (const tree of this.trees) if (++tree.tick >= 35) { tree.tick = 0; tree.frame = (tree.frame + 1) % 4; }
      this.objects.update(this.level.tiles, this.player.box, this.character.tileY, damage => this.character.changeHealth(-damage));
    },
    player: () => this.character.update(this.playerHooks()),
    enemies: () => this.updateEnemies(),
    camera: () => this.updateCamera(),
    ship: () => this.updateShip(),
  };

  private get player() { return this.character.movement; }
  private get animation() { return this.character.animation; }

  private setRasterRect(rectangle: Phaser.GameObjects.Rectangle, x: number, y: number, width: number, height: number): void {
    const camera = this.cameras.main, zoom = camera.zoom;
    const bounds = javaFillRect(x, y, width, height, zoom, Math.round(-camera.scrollX * zoom), Math.round(-camera.scrollY * zoom));
    rectangle.setPosition(bounds.x, bounds.y).setSize(bounds.width, bounds.height);
  }

  private updateBars(): void {
    this.setRasterRect(this.healthBar, 88, 48, this.character.healthWidth, 8);
    this.setRasterRect(this.powerBar, 108, 88, this.character.powerWidth, 4);
  }

  private addOverlayShade(alpha: number): void {
    const shade = this.add.rectangle(0, 0, WIDTH, HEIGHT, 0, alpha).setOrigin(0).setDepth(80);
    this.setRasterRect(shade, 0, 0, WIDTH, HEIGHT);
    this.overlayItems.push(shade);
  }

  private gamePoint(pointer: Phaser.Input.Pointer) {
    const camera = this.cameras.main;
    return {
      x: gameCoordinate(pointer.x, Math.round(-camera.scrollX * camera.zoom), camera.zoom),
      y: gameCoordinate(pointer.y, Math.round(-camera.scrollY * camera.zoom), camera.zoom),
    };
  }

  preload(): void {
    for (const name of ['background_menu', 'menu_background', 'playing_bg_img', 'big_clouds', 'small_clouds', 'water', 'health_power_bar', 'trap_atlas', 'ball', 'death_screen', 'completed_sprite', 'game_completed', 'pause_menu', 'options_background', 'credits_list', 'volume_buttons', 'rain_particle'])
      this.load.image(name, `${ASSET}${name}.png`);
    for (let i = 1; i <= 5; i++) this.load.image(`level${i}`, `${ASSET}lvls/${i}.png`);
    this.load.spritesheet('buttons', `${ASSET}button_atlas.png`, { frameWidth: 140, frameHeight: 56 });
    this.load.spritesheet('tiles', `${ASSET}outside_sprites.png`, { frameWidth: 32, frameHeight: 32 });
    this.load.spritesheet('waterTop', `${ASSET}water_atlas_animation.png`, { frameWidth: 32, frameHeight: 32 });
    this.load.spritesheet('player', `${ASSET}player_sprites.png`, { frameWidth: 64, frameHeight: 40 });
    this.load.spritesheet('ship', `${ASSET}ship.png`, { frameWidth: 78, frameHeight: 72 });
    this.load.spritesheet('crabby', `${ASSET}crabby_sprite.png`, { frameWidth: 72, frameHeight: 32 });
    this.load.spritesheet('pinkstar', `${ASSET}pinkstar_atlas.png`, { frameWidth: 34, frameHeight: 30 });
    this.load.spritesheet('shark', `${ASSET}shark_atlas.png`, { frameWidth: 34, frameHeight: 30 });
    this.load.spritesheet('potions', `${ASSET}potions_sprites.png`, { frameWidth: 12, frameHeight: 16 });
    this.load.spritesheet('containers', `${ASSET}objects_sprites.png`, { frameWidth: 40, frameHeight: 30 });
    this.load.spritesheet('cannon', `${ASSET}cannon_atlas.png`, { frameWidth: 40, frameHeight: 26 });
    this.load.spritesheet('grass', `${ASSET}grass_atlas.png`, { frameWidth: 32, frameHeight: 32 });
    this.load.spritesheet('tree1', `${ASSET}tree_one_atlas.png`, { frameWidth: 39, frameHeight: 92 });
    this.load.spritesheet('tree2', `${ASSET}tree_two_atlas.png`, { frameWidth: 62, frameHeight: 54 });
    this.load.spritesheet('urm', `${ASSET}urm_buttons.png`, { frameWidth: 56, frameHeight: 56 });
    this.load.spritesheet('soundButton', `${ASSET}sound_button.png`, { frameWidth: 42, frameHeight: 42 });
    this.load.spritesheet('question', `${ASSET}question_atlas.png`, { frameWidth: 14, frameHeight: 12 });
    this.load.spritesheet('exclamation', `${ASSET}exclamation_atlas.png`, { frameWidth: 14, frameHeight: 12 });
    this.load.audio('menuMusic', `${ASSET}audio/menu.wav`);
    this.load.audio('levelMusic', `${ASSET}audio/level1.wav`);
    this.load.audio('levelMusic2', `${ASSET}audio/level2.wav`);
    for (const name of ['die', 'gameover', 'lvlcompleted', 'jump', 'attack1', 'attack2', 'attack3']) this.load.audio(name, `${ASSET}audio/${name}.wav`);
  }

  create(): void {
    const resizeCamera = (size: Phaser.Structs.Size) => {
      const zoom = Math.min(size.width / WIDTH, size.height / HEIGHT);
      if (zoom <= 0) return;
      // Java clips to the window, so objects can extend beyond the game area.
      this.cameras.main.roundPixels = false;
      this.cameras.main.setViewport(0, 0, size.width, size.height).setOrigin(0, 0).setZoom(zoom)
        .setScroll(-centerOffset(size.width, WIDTH, zoom) / zoom, -centerOffset(size.height, HEIGHT, zoom) / zoom);
      this.updateMenuBackground();
      this.clipCreditsImage();
      this.updateUiRasters();
      const shade = this.overlayItems[0];
      if (shade instanceof Phaser.GameObjects.Rectangle) this.setRasterRect(shade, 0, 0, WIDTH, HEIGHT);
      if (this.healthBar?.scene && this.powerBar?.scene && this.character) this.updateBars();
      this.updateTreeEdges();
      this.updateTileSampling();
      this.updateWaterEdges();
      this.updateWaterHorizontalEdges();
      this.updateWaterTopEdges();
      this.updateTileEdges();
      this.updateOrderedTileEdges();
      this.updateVerticalTileEdges();
      this.updatePlayerSampling();
      this.updateShipSampling();
      this.updateEnemySampling();
      this.updateObjectSampling();
      for (const item of [...this.menuItems, ...this.overlayItems]) if (item instanceof Phaser.GameObjects.Image && item.getData('menuFrame') !== undefined) this.setMenuButtonFrame(item, item.getData('menuFrame'));
    };
    this.scale.on('resize', resizeCamera);
    this.events.once('shutdown', () => {
      this.scale.off('resize', resizeCamera);
      setAccountMenuVisible(false);
    });
    resizeCamera(this.scale.gameSize);
    this.sound.pauseOnBlur = false;
    for (const [key, field] of [['A', 'left'], ['D', 'right'], ['SPACE', 'jump']] as const) {
      this.input.keyboard!.on(`keydown-${key}`, () => {
        if (canHandleKey(this.mode === 'playing', this.overlay)) this.player[field] = true;
      });
      this.input.keyboard!.on(`keyup-${key}`, () => {
        if (canHandleKey(this.mode === 'playing', this.overlay)) this.player[field] = false;
      });
    }
    this.textures.get('volume_buttons').add('slider', 0, 84, 0, 215, 44);
    for (let i = 0; i < 3; i++) this.textures.get('volume_buttons').add(`knob${i}`, 0, i * 28, 0, 28, 44);
    this.input.keyboard!.on('keydown-ESC', () => {
      if (this.mode === 'options') this.showMenuFromScreen();
      else if (this.mode === 'playing' && (this.overlay === 'none' || this.overlay === 'pause')) {
        if (this.overlay === 'pause') this.closeOverlay(); else this.showPause();
      }
    });
    this.input.keyboard!.on('keyup-ESC', () => { if (this.mode === 'credits') this.showMenuFromScreen(true); });
    this.game.events.on('blur', () => { if (this.mode === 'playing') { this.player.left = false; this.player.right = false; } });
    const canvas = this.game.canvas;
    const preventContextMenu = (event: MouseEvent) => event.preventDefault();
    const clicks = new MouseClicks();
    canvas.addEventListener('contextmenu', preventContextMenu);
    this.events.once('shutdown', () => canvas.removeEventListener('contextmenu', preventContextMenu));
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => clicks.press(pointer.button, pointer.x, pointer.y));
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => clicks.move(pointer.x, pointer.y, pointer.isDown));
    this.input.on('pointerupoutside', (pointer: Phaser.Input.Pointer) => clicks.release(pointer.button));
    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      if (!clicks.release(pointer.button) || !canHandleClick(this.mode === 'playing', this.overlay)) return;
      if (pointer.button === 0) this.animation.attacking = true;
      else if (pointer.button === 2) this.character.powerAttack();
    });
    drawRegistrationArt(
      this.textures.get('buttons').getSourceImage() as HTMLImageElement,
      this.textures.get('game_completed').getSourceImage() as HTMLImageElement,
      this.textures.get('menu_background').getSourceImage() as HTMLImageElement,
    );
    this.showMenu();
    this.playSong('menuMusic');
    for (const [key, name] of [['buttons', 'button_atlas'], ['urm', 'urm_buttons'], ['soundButton', 'sound_button'], ['volume_buttons', 'volume_buttons']]) {
      void this.readRasterSource(name).then(source => {
        if (!source) return;
        this.uiRasterSources.set(key, source);
        this.updateUiRasters();
        for (const item of [...this.menuItems, ...this.overlayItems]) {
          if (item instanceof Phaser.GameObjects.Image && this.buttonGeometry.get(item)?.texture === key) {
            this.setMenuButtonFrame(item, item.getData('menuFrame'));
          }
        }
      }).catch(() => {});
    }
    void this.readRasterSource('background_menu').then(source => {
      this.menuBackgroundPixels = source;
      this.updateMenuBackground();
    }).catch(() => {});
  }

  private image(x: number, y: number, key: string, frame?: number | string): Phaser.GameObjects.Image {
    return this.add.image(x, y, key, frame).setOrigin(0);
  }

  private interactive(image: Phaser.GameObjects.Image): Phaser.GameObjects.Image {
    return image.setInteractive(new Phaser.Geom.Rectangle(0, 0, image.width, image.height), () => {
      const { x, y } = this.gamePoint(this.input.activePointer);
      return containsRect(this.buttonGeometry.get(image)?.bounds ?? image.getBounds(), Math.trunc(x), Math.trunc(y));
    });
  }

  private menuButton(x: number, y: number, key: string, frame: number | string, depth = 0): Phaser.GameObjects.Image {
    const button = this.image(x, y, key, frame).setScale(2).setDepth(depth);
    this.buttonGeometry.set(button, { texture: key, bounds: button.getBounds(), raster: `java-button-${key}-${x}-${y}` });
    return this.interactive(button);
  }

  private setMenuButtonFrame(image: Phaser.GameObjects.Image, number: number | string): void {
    image.setData('menuFrame', number);
    const geometry = this.buttonGeometry.get(image);
    if (geometry) {
      const { texture, bounds: { x, y } } = geometry, source = this.uiRasterSources.get(texture);
      const frame = this.textures.getFrame(texture, number);
      if (source && this.drawRaster(image, geometry.raster, frame, source, x, y, 2)) return;
      image.setTexture(texture, number).setPosition(x, y).setScale(2);
      if (texture === 'soundButton' || texture === 'volume_buttons') return;
    }
    const camera = this.cameras.main, zoom = camera.zoom, size = this.scale.gameSize;
    const offsetX = Math.round(-camera.scrollX * zoom), offsetY = Math.round(-camera.scrollY * zoom);
    const texture = image.texture, frame = texture.get(number), source = texture.source[0];
    const bx = shouldBiasImageAxis(image.x, offsetX, size.width, zoom, frame.width, frame.height) ? -1 : shouldRaiseImageAxis(image.x, offsetX, size.width, zoom, frame.width, frame.height) ? 1 : 0;
    const by = shouldBiasImageAxis(image.y, offsetY, size.height, zoom, frame.height, frame.width) ? -1 : shouldRaiseImageAxis(image.y, offsetY, size.height, zoom, frame.height, frame.width) ? 1 : 0;
    if (!bx && !by) { image.setFrame(number); return; }
    const key = `java-menu-button-${number}-${bx}-${by}`;
    if (!texture.has(key)) {
      const copy = texture.add(key, 0, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight);
      if (!copy) return;
      if (bx) { copy.u0 += bx * 0.00384 / source.width; copy.u1 += bx * 0.00384 / source.width; }
      if (by) { copy.v0 += by * 0.00384 / source.height; copy.v1 += by * 0.00384 / source.height; }
    }
    image.setFrame(key);
  }

  private showMenu(): void {
    this.mode = 'menu';
    setAccountMenuVisible(true);
    this.addMenuBackground();
    const panel = this.image(0, 50, 'menu_background').setScale(2);
    panel.x = WIDTH / 2 - panel.displayWidth / 2;
    this.menuItems.push(panel);
    this.addUiRaster(this.menuItems, panel);
    this.tileSamplingKey = '';
    this.updateTileSampling();
    const buttons = [0, 1, 3, 2];
    buttons.forEach((row, i) => {
      const button = this.menuButton(WIDTH / 2 - 140, (130 + i * 70) * 2, 'buttons', row * 3);
      this.setMenuButtonFrame(button, row * 3);
      let pressed = false;
      button.on('pointerover', (pointer: Phaser.Input.Pointer) => { if (!pointer.isDown) this.setMenuButtonFrame(button, row * 3 + (pressed ? 2 : 1)); });
      button.on('pointermove', (pointer: Phaser.Input.Pointer) => { if (!pointer.isDown) this.setMenuButtonFrame(button, row * 3 + (pressed ? 2 : 1)); });
      button.on('pointerout', (pointer: Phaser.Input.Pointer) => { if (!pointer.isDown) this.setMenuButtonFrame(button, row * 3 + (pressed ? 2 : 0)); });
      this.resetOnPointerUp(button, () => { pressed = false; this.setMenuButtonFrame(button, row * 3); });
      button.on('pointerdown', () => { pressed = true; this.setMenuButtonFrame(button, row * 3 + 2); });
      button.on('pointerup', () => {
        if (pressed) {
          if (i === 0) this.startPlaying();
          else if (i === 1) this.showOptions();
          else if (i === 2) this.showCredits();
          else { this.game.destroy(true); window.close(); }
          return;
        }
        if (i === 0) this.playSong(this.levelIndex % 2 === 0 ? 'levelMusic' : 'levelMusic2');
        pressed = false;
        this.setMenuButtonFrame(button, row * 3);
      });
      this.menuItems.push(button);
    });
  }

  private async readRasterSource(name: string): Promise<RasterSource | undefined> {
    const response = await fetch(`${ASSET}${name}.png`);
    if (!response.ok) return;
    // Decode the original bytes to avoid rounding colors through the loaded HTML image.
    const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context || !this.sys.isActive()) { bitmap.close(); return; }
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return { pixels: new Uint32Array(context.getImageData(0, 0, canvas.width, canvas.height).data.buffer), stride: canvas.width };
  }

  private addMenuBackground(): void {
    this.menuBackground = this.image(0, 0, 'background_menu').setDisplaySize(WIDTH, HEIGHT);
    this.menuItems.push(this.menuBackground);
    this.updateMenuBackground();
  }

  private updateMenuBackground(): void {
    const image = this.menuBackground, source = this.menuBackgroundPixels;
    if (!image || !source) return;
    if (!this.drawRaster(image, 'java-menu-background', this.textures.getFrame('background_menu'), source, 0, 0, 2)) {
      image.setTexture('background_menu').setPosition(0, 0).setDisplaySize(WIDTH, HEIGHT);
    }
  }

  private drawRaster(image: Phaser.GameObjects.Image, name: string, frame: Phaser.Textures.Frame,
    source: RasterSource, x: number, y: number, scale: number): boolean {
    const camera = this.cameras.main, zoom = camera.zoom;
    const ox = Math.round(-camera.scrollX * zoom), oy = Math.round(-camera.scrollY * zoom);
    const sampleZoom = zoom * scale / 2;
    const left = Math.max(0, Math.floor(ox + x * zoom)), top = Math.max(0, Math.floor(oy + y * zoom));
    // Canvas pixel buffers use integer dimensions even when the camera viewport is fractional.
    const right = Math.min(Math.floor(camera.width), Math.ceil(ox + (x + frame.width * scale) * zoom));
    const bottom = Math.min(Math.floor(camera.height), Math.ceil(oy + (y + frame.height * scale) * zoom));
    const width = right - left, height = bottom - top;
    const renderer = this.game.renderer;
    const max = renderer instanceof Phaser.Renderer.WebGL.WebGLRenderer ? renderer.getMaxTextureSize() : 4096;
    if (width <= 0 || height <= 0 || width > max || height > max) return false;
    let raster = this.rasterTextures.get(name);
    if (!raster) {
      const texture = this.textures.createCanvas(name, width, height);
      if (!texture) return false;
      raster = { texture, key: '' };
      this.rasterTextures.set(name, raster);
    }
    const key = `${frame.name}:${zoom}:${width}:${height}:${x}:${y}:${ox}:${oy}`;
    if (key !== raster.key) {
      const texture = raster.texture;
      texture.setSize(width, height);
      const context = texture.getContext(), output = context.createImageData(width, height);
      const pixels = new Uint32Array(output.data.buffer);
      const columns = Array.from({ length: width }, (_, column) => javaImageSample(left + column, x * 2 / scale, ox, sampleZoom, frame.width, frame.height));
      for (let row = 0; row < height; row++) {
        const sy = javaImageSample(top + row, y * 2 / scale, oy, sampleZoom, frame.height, frame.width);
        if (sy < 0 || sy >= frame.height) continue;
        const start = (frame.cutY + sy) * source.stride + frame.cutX;
        for (let column = 0; column < width; column++) {
          const sx = columns[column];
          if (sx >= 0 && sx < frame.width) pixels[row * width + column] = source.pixels[start + sx];
        }
      }
      context.putImageData(output, 0, 0);
      texture.refresh();
      raster.key = key;
    }
    image.setTexture(name).setPosition((left - ox) / zoom, (top - oy) / zoom).setDisplaySize(width / zoom, height / zoom);
    return true;
  }

  private clearMenuItems(): void {
    setAccountMenuVisible(false);
    for (const item of this.menuItems) item.destroy();
    this.menuItems = [];
    this.menuBackground = undefined;
  }

  private resetOnPointerUp(item: Phaser.GameObjects.GameObject, reset: () => void, shouldReset: (pointer: Phaser.Input.Pointer) => boolean = () => true): void {
    const creationEvent = this.input.activePointer.event;
    const onUp = (pointer: Phaser.Input.Pointer) => { if (pointer.event !== creationEvent && shouldReset(pointer)) reset(); };
    this.input.on('pointerup', onUp);
    this.input.on('pointerupoutside', onUp);
    item.once('destroy', () => {
      this.input.off('pointerup', onUp);
      this.input.off('pointerupoutside', onUp);
    });
  }

  private playSong(key: string): void {
    this.song?.destroy();
    this.song = undefined;
    if (!this.cache.audio.exists(key)) return;
    this.song = this.sound.add(key, { loop: true, volume: audioVolume(this.volume), mute: this.musicMuted }) as Phaser.Sound.WebAudioSound | Phaser.Sound.HTML5AudioSound;
    this.song.play();
  }

  private playEffect(key: string): void {
    if (!this.cache.audio.exists(key)) return;
    let effect = this.effects.get(key);
    if (!effect) {
      effect = this.sound.add(key, { volume: audioVolume(this.volume), mute: this.effectsMuted }) as Phaser.Sound.WebAudioSound | Phaser.Sound.HTML5AudioSound;
      this.effects.set(key, effect);
    }
    if (effect.isPlaying) effect.stop();
    effect.play();
  }

  private showMenuFromScreen(playMusic = false): void {
    this.clearMenuItems();
    this.creditsEntities = [];
    this.creditsImage = undefined;
    this.creditsOffset = 0;
    if (playMusic) this.playSong('menuMusic');
    this.showMenu();
  }

  private showOptions(): void {
    this.clearMenuItems(); this.mode = 'options';
    this.addMenuBackground();
    const panel = this.image(0, 66, 'options_background').setScale(2);
    panel.x = WIDTH / 2 - panel.displayWidth / 2;
    this.menuItems.push(panel);
    this.addUiRaster(this.menuItems, panel);
    this.tileSamplingKey = '';
    this.updateTileSampling();
    this.uiButton(this.menuItems, 'urm', 2, 774, 650, () => this.showMenuFromScreen());
    this.addAudioControls(this.menuItems);
  }

  private showCredits(): void {
    this.clearMenuItems(); this.mode = 'credits'; this.creditsOffset = 0;
    this.addMenuBackground();
    this.creditsImage = this.image(0, HEIGHT, 'credits_list').setScale(2);
    this.creditsImage.x = WIDTH / 2 - this.creditsImage.displayWidth / 2;
    this.menuItems.push(this.creditsImage);
    this.clipCreditsImage();
    const specs: [string, number, number][] = [['player', 83, 716], ['crabby', 249, 672], ['pinkstar', 1164, 672], ['shark', 1331, 716]];
    this.creditsEntities = specs.map(([key, x, y], i) =>
      this.image(x, y, key, Math.floor(this.creditsTick / 25) % [5, 9, 8, 8][i]).setScale(4));
    this.menuItems.push(...this.creditsEntities);
    for (const [index, image] of [this.creditsImage, ...this.creditsEntities].entries()) {
      image.setDepth(index + 1);
      this.addUiRaster(this.menuItems, image, CREDITS_SOURCES[image.texture.key as keyof typeof CREDITS_SOURCES]);
    }
  }

  private addUiRaster(target: Phaser.GameObjects.GameObject[], image: Phaser.GameObjects.Image, sourceName = image.texture.key): void {
    const key = image.texture.key;
    const replacement = this.image(0, 0, key).setVisible(false).setDepth(image.depth);
    this.uiRasters.set(image, replacement);
    image.once('destroy', () => this.uiRasters.delete(image));
    target.push(replacement);
    if (this.uiRasterSources.has(key)) this.updateUiRasters();
    else void this.readRasterSource(sourceName).then(source => {
      if (!source) return;
      this.uiRasterSources.set(key, source);
      this.updateUiRasters();
    }).catch(() => {});
  }

  private updateUiRasters(): void {
    for (const [image, replacement] of this.uiRasters) {
      const key = image.texture.key, source = this.uiRasterSources.get(key);
      const drawn = !!source && this.drawRaster(replacement, `java-ui-${key}`, image.frame, source, image.x, image.y, image.scaleX);
      replacement.setVisible(drawn);
      image.setVisible(!drawn);
    }
  }

  private clipCreditsImage(): void {
    const image = this.creditsImage;
    if (!image) return;
    const camera = this.cameras.main;
    const visibleRows = Math.ceil((camera.height / camera.zoom + camera.scrollY - image.y) / image.scaleY);
    if (visibleRows > 0 && visibleRows < image.height) image.setCrop(0, 0, image.width, visibleRows);
    else image.setCrop();
  }

  private uiButton(target: Phaser.GameObjects.GameObject[], key: string, row: number, x: number, y: number, action: () => void, depth = 0): void {
    const id = `${this.mode}:${this.overlay}:${key}:${row}:${x}:${y}`;
    let pressed = this.buttonPressed.get(id) ?? false;
    const button = this.menuButton(x, y, key, row * 3 + (pressed ? 2 : this.buttonHover.get(id) ? 1 : 0), depth);
    this.setMenuButtonFrame(button, row * 3 + (pressed ? 2 : this.buttonHover.get(id) ? 1 : 0));
    const move = (x: number, y: number) => {
      const over = containsRect(this.buttonGeometry.get(button)!.bounds, Math.trunc(x), Math.trunc(y));
      this.buttonHover.set(id, over);
      this.setMenuButtonFrame(button, row * 3 + (pressed ? 2 : over ? 1 : 0));
    };
    const movePointer = (pointer: Phaser.Input.Pointer) => {
      const { x, y } = this.gamePoint(pointer);
      if (!pointer.isDown) move(x, y);
    };
    this.input.on('pointermove', movePointer);
    button.once('destroy', () => this.input.off('pointermove', movePointer));
    const reset = () => { pressed = false; this.buttonPressed.set(id, false); this.buttonHover.set(id, false); this.setMenuButtonFrame(button, row * 3); };
    this.resetOnPointerUp(button, reset);
    button.on('pointerdown', () => { pressed = true; this.buttonPressed.set(id, true); this.setMenuButtonFrame(button, row * 3 + 2); });
    button.on('pointerup', () => { if (pressed) { reset(); action(); } });
    target.push(button);
  }

  private addAudioControls(target: Phaser.GameObjects.GameObject[], depth = 0): void {
    const overNavigation = (x: number, y: number) => target.some(item => {
      const geometry = item instanceof Phaser.GameObjects.Image ? this.buttonGeometry.get(item) : undefined;
      return geometry?.texture === 'urm' && containsRect(geometry.bounds, Math.trunc(x), Math.trunc(y));
    });
    const releaseAudio = (pointer: Phaser.Input.Pointer) => {
      const { x, y } = this.gamePoint(pointer);
      return !overNavigation(x, y);
    };
    const buttons: Phaser.GameObjects.Image[] = [];
    for (let i = 0; i < 2; i++) {
      const button = this.menuButton(900, i === 0 ? 280 : 372, 'soundButton', (i === 0 ? this.musicMuted : this.effectsMuted) ? 3 : 0, depth);
      const frame = (state: number) => this.setMenuButtonFrame(button, ((i === 0 ? this.musicMuted : this.effectsMuted) ? 3 : 0) + state);
      frame(this.audioPressed[i] ? 2 : this.audioHover[i] ? 1 : 0);
      this.resetOnPointerUp(button, () => { this.audioPressed[i] = false; this.audioHover[i] = false; frame(0); }, releaseAudio);
      button.on('pointerdown', () => { this.audioPressed[i] = true; frame(2); });
      button.on('pointerup', () => {
        if (this.audioPressed[i]) {
          if (i === 0) { this.musicMuted = !this.musicMuted; this.song?.setMute(this.musicMuted); }
          else {
            this.effectsMuted = !this.effectsMuted;
            for (const effect of this.effects.values()) effect.setMute(this.effectsMuted);
            if (!this.effectsMuted) this.playEffect('jump');
          }
        }
        this.audioPressed[i] = false; frame(0);
      });
      buttons.push(button);
      target.push(button);
    }
    const slider = this.image(618, 556, 'volume_buttons', 'slider').setScale(2).setDepth(depth);
    target.push(slider);
    this.addUiRaster(target, slider);
    const knobFrame = this.audioPressed[2] ? 'knob2' : this.audioHover[2] ? 'knob1' : 'knob0';
    const knob = this.menuButton(this.volumeX - 28, 556, 'volume_buttons', knobFrame, depth);
    const knobGeometry = this.buttonGeometry.get(knob)!;
    knobGeometry.raster = 'java-volume-knob';
    this.setMenuButtonFrame(knob, knobFrame);
    knob.on('pointerdown', () => { this.audioPressed[2] = true; this.setMenuButtonFrame(knob, 'knob2'); });
    this.resetOnPointerUp(knob, () => { this.audioPressed[2] = false; this.audioHover[2] = false; this.setMenuButtonFrame(knob, 'knob0'); }, releaseAudio);
    const moveAudio = (x: number, y: number) => {
      if (overNavigation(x, y)) return;
      const controls = [...buttons, knob];
      const over = controls.findIndex(item => containsRect(this.buttonGeometry.get(item)!.bounds, Math.trunc(x), Math.trunc(y)));
      controls.forEach((item, i) => {
        this.audioHover[i] = i === over;
        const state = this.audioPressed[i] ? 2 : this.audioHover[i] ? 1 : 0;
        this.setMenuButtonFrame(item, i === 2 ? `knob${state}` : ((i === 0 ? this.musicMuted : this.effectsMuted) ? 3 : 0) + state);
      });
    };
    const changeVolume = (x: number) => {
      this.volumeX = Math.max(646, Math.min(1020, Math.trunc(x)));
      knobGeometry.bounds.x = this.volumeX - 28;
      this.setMenuButtonFrame(knob, knob.getData('menuFrame'));
      const value = Math.fround((this.volumeX - 646) / 374);
      if (value !== this.sliderValue) {
        this.sliderValue = value;
        this.volume = value;
        this.song?.setVolume(audioVolume(this.volume));
        for (const effect of this.effects.values()) effect.setVolume(audioVolume(this.volume));
      }
    };
    const movePointer = (pointer: Phaser.Input.Pointer) => {
      const { x, y } = this.gamePoint(pointer);
      if (!pointer.isDown) moveAudio(x, y);
      else if (this.audioPressed[2]) changeVolume(x);
    };
    this.input.on('pointermove', movePointer);
    knob.once('destroy', () => this.input.off('pointermove', movePointer));
    target.push(knob);
  }

  private startPlaying(playMusic = true, changeSpawn = false): void {
    this.clearMenuItems();
    this.mode = 'playing';
    this.tileSamplingKey = '';
    this.waterEdgeKey = '';
    this.waterTopEdgeKey = '';
    this.waterHorizontalEdgeKey = '';
    this.tileEdgeKey = '';
    this.orderedTileEdgeKey = '';
    this.verticalTileEdgeKey = '';
    const source = this.textures.get(`level${this.levelIndex + 1}`).getSourceImage() as HTMLImageElement;
    const canvas = document.createElement('canvas');
    canvas.width = source.width; canvas.height = source.height;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(source, 0, 0);
    this.level = readLevel(source.width, source.height, context.getImageData(0, 0, source.width, source.height).data);
    if (!this.level.spawn) throw new Error('Level has no player spawn');
    if (!this.playerSpawn || changeSpawn) this.playerSpawn = this.level.spawn;
    if (this.character) this.character.reset(this.playerSpawn.x, this.playerSpawn.y, this.level.tiles);
    else this.character = new Player(this.playerSpawn.x, this.playerSpawn.y, this.level.tiles);
    this.playerDying = false;
    this.drawRain = Math.random() >= 0.8;
    const existingObjects = this.objectLevels.get(this.levelIndex);
    this.objects = existingObjects ?? new ObjectManager(this.level.objects);
    if (existingObjects) this.objects.reset();
    else this.objectLevels.set(this.levelIndex, this.objects);
    this.worldItems.push(this.image(0, 0, 'playing_bg_img').setDisplaySize(WIDTH, HEIGHT));
    for (let i = 0; i < 4; i++) this.bigClouds.push(this.image(i * 896, 408, 'big_clouds').setDisplaySize(896, 202).setDepth(0.001));
    for (let i = 0; i < 8; i++) this.smallClouds.push(this.image(592 * i, this.smallCloudPositions[i], 'small_clouds').setDisplaySize(148, 48).setDepth(0.002));
    if (this.drawRain) for (let i = 0; i < this.rain.drops.length; i++)
      this.rainImages.push(this.image(0, 0, 'rain_particle').setDisplaySize(3, 12).setDepth(1));
    this.ship = this.image(200, 576, 'ship', 0).setScale(2).setDepth(2).setVisible(this.drawShip);
    this.shipTopEdge = this.image(0, 0, 'ship', 0).setDepth(2.0005).setVisible(false);
    this.worldItems.push(...this.bigClouds, ...this.smallClouds, this.ship, this.shipTopEdge);
    this.level.tiles.forEach((row, y) => row.forEach((tile, x) => {
      // Tile 11 is fully transparent; omit it to avoid sampling adjacent atlas frames.
      if (tile === 11) return;
      const image = tile === 48 ? this.image(x * 64, y * 64, 'waterTop', 0)
        : tile === 49 ? this.image(x * 64, y * 64, 'water') : this.image(x * 64, y * 64, 'tiles', tile);
      image.setDisplaySize(64, 64).setDepth(10);
      image.setData('worldX', x * 64);
      image.setData('samplingFrame', tile === 49 ? '__BASE' : tile === 48 ? 0 : tile);
      this.worldItems.push(image);
      if (tile === 48) this.water.push(image);
    }));
    for (const grass of this.level.grass) {
      const image = this.image(grass.x, grass.y, 'grass', grass.type).setScale(2).setDepth(25);
      image.setData('worldX', grass.x);
      image.setData('samplingFrame', grass.type);
      this.worldItems.push(image);
    }
    let levelEnemies = this.enemyLevels.get(this.levelIndex);
    if (levelEnemies) for (const enemy of levelEnemies) enemy.reset();
    else {
      levelEnemies = [...this.level.enemies].sort((a, b) => a.type - b.type).map(item => new Enemy(item.type, item.x, item.y));
      this.enemyLevels.set(this.levelIndex, levelEnemies);
    }
    for (const enemy of levelEnemies) {
      const image = this.image(0, 0, ['crabby', 'pinkstar', 'shark'][enemy.type], 0).setScale(2).setDepth(30);
      this.enemies.push({ enemy, image });
      this.worldItems.push(image);
    }
    this.playerImage = this.image(0, 0, 'player', 0).setScale(2).setDepth(40);
    this.worldItems.push(this.playerImage);
    const savedTrees = this.treeLevels.get(this.levelIndex);
    if (savedTrees) {
      this.trees = savedTrees;
      for (const tree of this.trees) tree.image = this.image(0, 0, tree.type === 7 ? 'tree1' : 'tree2', 0).setScale(2).setDepth(50);
    } else {
      for (const item of this.level.objects.filter(item => item.type >= 7)) {
        const image = this.image(0, 0, item.type === 7 ? 'tree1' : 'tree2', 0).setScale(2).setDepth(50);
        this.trees.push({ ...item, tick: 0, frame: Math.floor(Math.random() * 4), image });
      }
      this.treeLevels.set(this.levelIndex, this.trees);
    }
    this.trees.forEach((tree, i) => {
      tree.image.setDepth(50 + i * 0.001);
      tree.edge = this.image(0, 0, tree.type === 7 ? 'tree1' : 'tree2', 0).setDepth(50 + i * 0.001 + 0.0005).setVisible(false);
    });
    this.statusBar = this.image(20, 20, 'health_power_bar').setDisplaySize(384, 116).setDepth(41);
    this.worldItems.push(this.statusBar);
    this.healthBar = this.add.rectangle(88, 48, 300, 8, 0xff0000).setOrigin(0).setDepth(41);
    this.powerBar = this.add.rectangle(108, 88, 208, 4, 0xffff00).setOrigin(0).setDepth(41);
    if (playMusic) this.playSong(this.levelIndex % 2 === 0 ? 'levelMusic' : 'levelMusic2');
  }

  update(time: number, delta: number): void {
    if (this.lastFrameTime !== undefined) delta = Math.max(0, time - this.lastFrameTime);
    this.lastFrameTime = time;
    if (this.mode === 'credits') {
      this.accumulated += delta;
      while (this.accumulated >= 5) {
        this.accumulated -= 5;
        this.creditsOffset = Math.fround(this.creditsOffset - Math.fround(0.2));
        this.creditsTick++;
      }
      const creditsY = Math.trunc(Math.fround(HEIGHT + this.creditsOffset));
      if (this.creditsImage && this.creditsImage.y !== creditsY) {
        this.creditsImage.y = creditsY;
        this.clipCreditsImage();
      }
      this.creditsEntities.forEach((image, i) => image.setFrame(Math.floor(this.creditsTick / 25) % [5, 9, 8, 8][i]));
      this.updateUiRasters();
      return;
    }
    if (this.mode !== 'playing' || this.overlay !== 'none') return;
    this.accumulated += delta;
    while (this.accumulated >= 5) {
      this.accumulated -= 5;
      updatePlaying(this.playerDying, this.drawRain, this.playingSteps);
      if (this.overlay !== 'none') break;
    }
    for (const item of this.worldItems) if (item instanceof Phaser.GameObjects.Image && item.getData('worldX') !== undefined)
      item.x = item.getData('worldX') - this.offset;
    this.bigClouds.forEach((image, i) => image.x = i * 896 - Math.trunc(this.offset * 0.3));
    this.smallClouds.forEach((image, i) => image.x = i * 592 - Math.trunc(this.offset * 0.7));
    this.ship.setPosition(200 - this.offset, Math.trunc(Math.fround(576 + this.shipMotion.y))).setFrame(this.shipMotion.frame);
    this.playerImage.setPosition(Math.trunc(Math.fround(this.player.box.x - 42)) - this.offset,
      Math.trunc(Math.fround(Math.fround(this.player.box.y - 8) + Math.trunc(this.player.pushDrawOffset))))
      .setFrame(this.animation.state * 8 + this.animation.index).setFlipX(this.player.flip === -1);
    this.updateBars();
    this.renderObjects();
    this.updateObjectSampling();
    this.updateTileSampling();
    this.updateWaterEdges();
    this.updateWaterHorizontalEdges();
    this.updateWaterTopEdges();
    this.updateTileEdges();
    this.updateOrderedTileEdges();
    this.updateVerticalTileEdges();
    this.updatePlayerSampling();
    this.updateShipSampling();
    this.rainImages.forEach((image, i) => image.setPosition(Math.trunc(this.rain.drops[i].x) - this.offset, Math.trunc(this.rain.drops[i].y)));
    for (const effect of this.dialogue.items) {
      let image = this.dialogueImages.get(effect);
      if (!image && effect.active) {
        image = this.image(0, 0, effect.type === 0 ? 'question' : 'exclamation', 0).setScale(2).setDepth(70);
        this.dialogueImages.set(effect, image);
      }
      if (image) image.setVisible(effect.active).setPosition(effect.x - this.offset, effect.y).setFrame(effect.index);
    }
    for (const { enemy, image } of this.enemies) {
      image.setVisible(enemy.active);
      const xOffset = [52, 18, 16][enemy.type];
      const yOffset = [18, 14, 12][enemy.type];
      const columns = enemy.type === 0 ? 9 : 8;
      image.setPosition(Math.trunc(enemy.box.x) - this.offset - xOffset,
        Math.trunc(enemy.box.y) - yOffset + Math.trunc(enemy.pushDrawOffset))
        .setFrame(enemy.state * columns + enemy.index).setFlipX(enemy.walkDir === 2);
    }
    this.updateEnemySampling();
  }

  private updateEnemies(): void {
    const hooks: EnemyHooks = {
      hitPlayer: (damage, enemy) => this.character.changeHealth(-damage, enemy.box.x),
      onSpikes: enemy => { if (this.objects.touchesSpikes(enemy.box)) enemy.hurt(200); },
      dialogue: (x, y, type) => this.dialogue.add(x, y, type),
    };
    let anyActive = false;
    for (const { enemy } of this.enemies) if (enemy.active) { enemy.update(this.level.tiles, this.player.box, hooks); anyActive = true; }
    if (!anyActive) {
      this.song?.stop(); this.playEffect('lvlcompleted');
      if (this.levelIndex === 4) {
        this.clearPlaying(); this.levelIndex = 0; this.startPlaying(false); this.showOverlay('gameCompleted');
      } else this.showOverlay('levelCompleted');
    }
  }

  private updateCamera(): void {
    this.offset = cameraOffset(this.player.box.x, this.offset, this.level.offset);
  }

  private updateShip(): void {
    if (this.drawShip) this.shipMotion.update();
  }

  private playerHooks(): PlayerHooks {
    return {
      potion: player => this.objects.checkPotions(player.movement.box, type => {
        if (type === 0) player.changeHealth(15); else player.changePower(10);
      }),
      spikes: player => { if (this.objects.touchesSpikes(player.movement.box)) player.kill(); },
      water: box => isEntityInWater(box, this.level.tiles),
      enemyHit: box => checkEnemyHit(this.enemies.map(({ enemy }) => enemy), box),
      objectHit: box => this.objects.checkHit(box),
      effect: name => this.playEffect(name === 'attack' ? `attack${1 + Math.floor(Math.random() * 3)}` : name),
      dying: () => { this.playerDying = true; },
      gameOver: () => { this.song?.stop(); this.showOverlay('gameOver'); },
    };
  }

  private showOverlay(kind: 'gameOver' | 'levelCompleted' | 'gameCompleted'): void {
    this.overlay = kind;
    this.addOverlayShade(200 / 255);
    const key = kind === 'gameOver' ? 'death_screen' : kind === 'levelCompleted' ? 'completed_sprite' : 'game_completed';
    const background = this.image(0, kind === 'levelCompleted' ? 150 : 200, key).setScale(2).setDepth(81);
    background.x = WIDTH / 2 - background.displayWidth / 2;
    this.overlayItems.push(background);
    this.addUiRaster(this.overlayItems, background);
    this.tileSamplingKey = '';
    this.updateTileSampling();
    if (kind === 'gameCompleted') {
      this.overlayButton('buttons', 2, WIDTH / 2 - 140, 540, () => this.returnMenu());
      this.overlayButton('buttons', 3, WIDTH / 2 - 140, 400, () => { this.clearPlaying(); this.levelIndex = 0; this.showCredits(); });
      return;
    }
    const menuX = kind === 'gameOver' ? 670 : 660;
    const nextX = kind === 'gameOver' ? 880 : 890;
    this.overlayButton('urm', 2, menuX, 390, () => this.returnMenu());
    this.overlayButton('urm', 0, nextX, 390, () => {
      if (kind === 'levelCompleted') { this.levelIndex++; this.drawShip = false; }
      this.restartLevel(true, kind === 'levelCompleted');
    });
  }

  private showPause(): void {
    this.overlay = 'pause';
    this.addOverlayShade(150 / 255);
    const panel = this.image(0, 50, 'pause_menu').setScale(2).setDepth(81);
    panel.x = WIDTH / 2 - panel.displayWidth / 2;
    this.overlayItems.push(panel);
    this.addUiRaster(this.overlayItems, panel);
    this.tileSamplingKey = '';
    this.updateTileSampling();
    this.overlayButton('urm', 2, 626, 650, () => this.returnMenu());
    this.overlayButton('urm', 1, 774, 650, () => this.restartLevel(false));
    this.overlayButton('urm', 0, 924, 650, () => this.closeOverlay());
    this.addAudioControls(this.overlayItems, 82);
  }

  private closeOverlay(): void {
    for (const item of this.overlayItems) item.destroy();
    this.overlayItems = [];
    this.overlay = 'none';
  }

  private overlayButton(key: string, row: number, x: number, y: number, action: () => void): void {
    this.uiButton(this.overlayItems, key, row, x, y, action, 82);
  }

  private clearPlaying(): void {
    for (const item of this.overlayItems) item.destroy();
    for (const item of this.worldItems) item.destroy();
    for (const pieces of this.verticalTileEdges.values()) for (const piece of pieces) piece.destroy();
    this.verticalTileEdges.clear(); this.verticalCroppedStarts.clear();
    for (const pieces of this.orderedTileEdges.values()) for (const piece of pieces) piece.destroy();
    this.orderedTileEdges.clear(); this.croppedTileStarts.clear();
    for (const piece of this.tileEdges.values()) piece.destroy();
    this.tileEdges.clear();
    for (const pieces of this.waterTopEdges.values()) for (const piece of pieces) piece.destroy();
    this.waterTopEdges.clear();
    for (const piece of this.waterHorizontalEdges.values()) piece.destroy();
    this.waterHorizontalEdges.clear();
    for (const piece of this.waterEdges.values()) piece.destroy();
    this.waterEdges.clear();
    for (const pieces of this.tilePieces.values()) for (const piece of pieces) piece.destroy();
    this.tilePieces.clear();
    for (const image of this.objectImages.values()) image.destroy();
    for (const tree of this.trees) { tree.image.destroy(); tree.edge?.destroy(); }
    for (const image of this.rainImages) image.destroy();
    for (const image of this.dialogueImages.values()) image.destroy();
    this.rainImages = []; this.dialogueImages.clear(); this.dialogue.clear();
    this.healthBar.destroy(); this.powerBar.destroy();
    this.overlayItems = []; this.worldItems = []; this.objectImages.clear(); this.trees = [];
    this.water = []; this.bigClouds = []; this.smallClouds = []; this.enemies = [];
    this.overlay = 'none'; this.accumulated = 0;
  }

  private restartLevel(playMusic = true, changeSpawn = false): void { this.clearPlaying(); this.startPlaying(playMusic, changeSpawn); }

  private returnMenu(): void {
    const finished = this.overlay === 'gameCompleted';
    this.clearPlaying();
    if (finished) this.levelIndex = 0;
    this.mode = 'menu';
    this.playSong('menuMusic');
    this.showMenu();
  }

  private renderObjects(): void {
    const objects = [...this.objects.potions, ...this.objects.containers, ...this.objects.spikes, ...this.objects.cannons];
    for (const object of objects) {
      let image = this.objectImages.get(object);
      if (!image) {
        const key = object.type <= 1 ? 'potions' : object.type <= 3 ? 'containers' : object.type === 4 ? 'trap_atlas' : 'cannon';
        image = this.image(0, 0, key, object.type === 4 ? undefined : 0).setScale(2).setDepth(objectDrawDepth(object.type));
        this.objectImages.set(object, image);
        if (object.type === 4) this.tileSamplingKey = '';
      }
      image.setVisible(object.active);
      if (object.type <= 1) image.setPosition(Math.trunc(Math.fround(Math.fround(object.box.x - 6) - this.offset)), Math.trunc(Math.fround(object.box.y - 4)))
        .setFrame((object.type === 0 ? 7 : 0) + object.index);
      else if (object.type <= 3) image.setPosition(Math.trunc(object.box.x - (object.type === 3 ? 14 : 16)) - this.offset,
        Math.trunc(object.box.y - (object.type === 3 ? 24 : 10))).setFrame((object.type === 2 ? 8 : 0) + object.index);
      else if (object.type === 4) image.setPosition(Math.trunc(object.box.x) - this.offset, Math.trunc(object.box.y - 32));
      else image.setPosition(Math.trunc(object.box.x) - this.offset, Math.trunc(object.box.y)).setFrame(object.index).setFlipX(object.type === 6);
    }
    for (const projectile of this.objects.projectiles) {
      let image = this.objectImages.get(projectile);
      if (!image) { image = this.image(0, 0, 'ball').setDisplaySize(30, 30).setDepth(24); this.objectImages.set(projectile, image); }
      image.setVisible(projectile.active).setPosition(Math.trunc(Math.fround(projectile.box.x - this.offset)), Math.trunc(projectile.box.y));
    }
    for (const tree of this.trees) {
      const x = tree.type === 7 ? tree.x - 7 : tree.type === 8 ? tree.x + 25 : tree.x + 38 - 124;
      const y = tree.type === 7 ? tree.y - 56 : tree.y - 57;
      tree.image.setPosition(x - this.offset, y).setFrame(tree.frame).setFlipX(tree.type === 9);
    }
    this.updateTreeEdges();
  }

  private updateTreeEdges(): void {
    const camera = this.cameras.main;
    const zoom = camera.zoom;
    const offsetY = Math.round(-camera.scrollY * zoom);
    for (const tree of this.trees) {
      if (!tree.edge) continue;
      const image = tree.image, texture = image.texture, frame = texture.get(tree.frame), source = texture.source[0];
      const offsetX = Math.round(-camera.scrollX * zoom), size = this.scale.gameSize;
      const bx = shouldBiasImageAxis(image.x, offsetX, size.width, zoom, frame.width, frame.height) ? -1 : !image.flipX && shouldRaiseImageAxis(image.x, offsetX, size.width, zoom, frame.width, frame.height, true) ? 1 : 0;
      const by = shouldBiasImageAxis(image.y, offsetY, size.height, zoom, frame.height, frame.width);
      if (!bx && !by) image.setFrame(tree.frame);
      else {
        const key = `java-tree-${tree.frame}-${Number(bx)}-${Number(by)}-${Number(image.flipX)}`;
        if (!texture.has(key)) {
          const copy = texture.add(key, 0, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight);
          if (copy) {
            if (bx) { copy.u0 += (image.flipX ? -bx : bx) * 0.00384 / source.width; copy.u1 += (image.flipX ? -bx : bx) * 0.00384 / source.width; }
            if (by) { copy.v0 -= 0.00384 / source.height; copy.v1 -= 0.00384 / source.height; }
          }
        }
        image.setFrame(key);
      }
      // shortcut: corrects tree top edges only; other sprite sampling still differs from Java.
      const y = spriteTopEdge(tree.image.y, zoom, offsetY);
      tree.edge.setVisible(y !== undefined);
      if (y !== undefined) tree.edge.setPosition(tree.image.x, y).setScale(2, 1 / zoom)
        .setFrame(tree.frame).setFlipX(tree.type === 9).setCrop(0, 0, tree.image.width, 1);
    }
  }




  private updateObjectSampling(): void {
    const camera = this.cameras.main, zoom = camera.zoom, size = this.scale.gameSize;
    const offsetX = Math.round(-camera.scrollX * zoom), offsetY = Math.round(-camera.scrollY * zoom);
    for (const [object, image] of this.objectImages) {
      if (!('type' in object) || object.type < 2 || object.type === 4 || !image.visible) continue;
      const number = object.type <= 3 ? (object.type === 2 ? 8 : 0) + object.index : object.index;
      const texture = image.texture, frame = texture.get(number), source = texture.source[0];
      const bx = shouldBiasImageAxis(image.x, offsetX, size.width, zoom, frame.width, frame.height) ? -1 : shouldRaiseImageAxis(image.x, offsetX, size.width, zoom, frame.width, frame.height) ? 1 : 0;
      const by = shouldBiasImageAxis(image.y, offsetY, size.height, zoom, frame.height, frame.width) ? -1 : shouldRaiseImageAxis(image.y, offsetY, size.height, zoom, frame.height, frame.width) ? 1 : 0;
      if (!bx && !by) { image.setFrame(number); continue; }
      const key = `java-object-${number}-${bx}-${by}-${Number(image.flipX)}`;
      if (!texture.has(key)) {
        const copy = texture.add(key, 0, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight);
        if (!copy) continue;
        if (bx) { copy.u0 += (image.flipX ? -bx : bx) * 0.00384 / source.width; copy.u1 += (image.flipX ? -bx : bx) * 0.00384 / source.width; }
        if (by) { copy.v0 += by * 0.00384 / source.height; copy.v1 += by * 0.00384 / source.height; }
      }
      image.setFrame(key);
    }
  }

  private updateEnemySampling(): void {
    const camera = this.cameras.main, zoom = camera.zoom, size = this.scale.gameSize;
    const offsetX = Math.round(-camera.scrollX * zoom), offsetY = Math.round(-camera.scrollY * zoom);
    for (const {enemy, image} of this.enemies) {
      if (!image.visible) continue;
      const number = enemy.state * (enemy.type === 0 ? 9 : 8) + enemy.index;
      const texture = image.texture, frame = texture.get(number), source = texture.source[0];
      const bx = image.flipX ? 0 : shouldBiasImageAxis(image.x, offsetX, size.width, zoom, frame.width, frame.height) ? -1 : shouldRaiseImageAxis(image.x, offsetX, size.width, zoom, frame.width, frame.height) ? 1 : 0;
      const by = shouldBiasImageAxis(image.y, offsetY, size.height, zoom, frame.height, frame.width) ? -1 : shouldRaiseImageAxis(image.y, offsetY, size.height, zoom, frame.height, frame.width) ? 1 : 0;
      if (!bx && !by) { image.setFrame(number); continue; }
      const key = `java-enemy-${number}-${Number(bx)}-${Number(by)}`;
      if (!texture.has(key)) {
        const copy = texture.add(key, 0, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight);
        if (!copy) continue;
        if (bx) { copy.u0 += bx * 0.00384 / source.width; copy.u1 += bx * 0.00384 / source.width; }
        if (by) { copy.v0 += by * 0.00384 / source.height; copy.v1 += by * 0.00384 / source.height; }
      }
      image.setFrame(key);
    }
  }


  private updateShipSampling(): void {
    const image = this.ship;
    if (!image?.scene || !image.visible) return;
    const camera = this.cameras.main, zoom = camera.zoom, size = this.scale.gameSize;
    const offsetX = Math.round(-camera.scrollX * zoom), offsetY = Math.round(-camera.scrollY * zoom);
    const texture = image.texture, frame = texture.get(this.shipMotion.frame), source = texture.source[0];
    const bx = shouldBiasImageAxis(image.x, offsetX, size.width, zoom, frame.width, frame.height) ? -1 : shouldRaiseImageAxis(image.x, offsetX, size.width, zoom, frame.width, frame.height) ? 1 : 0;
    const by = shouldBiasImageAxis(image.y, offsetY, size.height, zoom, frame.height, frame.width) ? -1 : shouldRaiseImageAxis(image.y, offsetY, size.height, zoom, frame.height, frame.width) ? 1 : 0;
    if (!bx && !by) image.setFrame(this.shipMotion.frame);
    else {
      const key = `java-ship-${this.shipMotion.frame}-${bx}-${by}`;
      if (!texture.has(key)) {
        const copy = texture.add(key, 0, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight);
        if (!copy) return;
        if (bx) { copy.u0 += bx * 0.00384 / source.width; copy.u1 += bx * 0.00384 / source.width; }
        if (by) { copy.v0 += by * 0.00384 / source.height; copy.v1 += by * 0.00384 / source.height; }
      }
      image.setFrame(key);
    }
    const y = spriteTopEdge(image.y, zoom, offsetY);
    this.shipTopEdge.setVisible(y !== undefined);
    if (y !== undefined) this.shipTopEdge.setPosition(image.x, y).setScale(2, 1 / zoom)
      .setFrame(image.frame.name).setCrop(0, 0, image.width, 1);
  }

  private updatePlayerSampling(): void {
    const image = this.playerImage;
    if (!image?.scene || !this.animation) return;
    const camera = this.cameras.main, zoom = camera.zoom, size = this.scale.gameSize;
    const offsetX = Math.round(-camera.scrollX * zoom), offsetY = Math.round(-camera.scrollY * zoom);
    const number = this.animation.state * 8 + this.animation.index;
    const texture = image.texture, frame = texture.get(number), source = texture.source[0];
    const bx = !image.flipX && shouldBiasImageAxis(image.x, offsetX, size.width, zoom, frame.width, frame.height, true);
    const by = shouldBiasImageAxis(image.y, offsetY, size.height, zoom, frame.height, frame.width) ? -1 : shouldRaiseImageAxis(image.y, offsetY, size.height, zoom, frame.height, frame.width, false, 0.007) ? 1 : 0;
    if (!bx && !by) { image.setFrame(number); return; }
    const key = `java-player-${number}-${Number(bx)}-${Number(by)}`;
    if (!texture.has(key)) {
      const copy = texture.add(key, 0, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight);
      if (!copy) return;
      if (bx) { copy.u0 -= 0.00384 / source.width; copy.u1 -= 0.00384 / source.width; }
      if (by) { const bias = by * (by > 0 ? 0.006 : 0.00384) / source.height; copy.v0 += bias; copy.v1 += bias; }
    }
    image.setFrame(key);
  }





  private updateVerticalTileEdges(): void {
    if (this.verticalTileEdgeKey === this.tileSamplingKey) return;
    this.verticalTileEdgeKey = this.tileSamplingKey;
    for (const pieces of this.verticalTileEdges.values()) for (const piece of pieces) piece.setVisible(false);
    const camera = this.cameras.main, zoom = camera.zoom, offsetY = Math.round(-camera.scrollY * zoom);
    const tiles = this.worldItems.filter((item): item is Phaser.GameObjects.Image => item instanceof Phaser.GameObjects.Image && item.texture.key === 'tiles' && item.visible);
    const lookup = new Map(tiles.map(item => [`${item.getData('worldX')}:${item.y}`, item]));
    for (const upper of tiles) {
      const lower = lookup.get(`${upper.getData('worldX')}:${upper.y + 64}`);
      const end = (upper.y + 64) * zoom + offsetY;
      if (!lower || (upper.isCropped && !this.croppedTileStarts.has(upper)) || (lower.isCropped && !this.croppedTileStarts.has(lower)) || Math.abs(end - Math.floor(end) - 0.5) >= 1e-8) continue;
      const rraw = lower.texture.get(lower.getData('samplingFrame')), rf = lower.frame;
      const lowerX = this.croppedTileStarts.has(lower) ? 0.01 : 0;
      lower.setCrop(lowerX, 0.01, 32 - lowerX, 31.99);
      const rc = (lower as unknown as { _crop: { u0: number; u1: number; v0: number; v1: number } })._crop;
      rc.u0 += rf.u0 - rraw.u0; rc.u1 += rf.u0 - rraw.u0;
      rc.v0 += rf.v0 - rraw.v0; rc.v1 += rf.v0 - rraw.v0;
      this.verticalCroppedStarts.add(lower);
      let pieces = this.verticalTileEdges.get(upper);
      if (!pieces) {
        pieces = [this.image(0, 0, upper.texture.key), this.image(0, 0, lower.texture.key)];
        this.verticalTileEdges.set(upper, pieces);
      }
      for (let i = 0; i < 2; i++) {
        const item = i ? lower : upper, index = i ? 0 : 31, piece = pieces[i];
        const raw = item.texture.get(item.getData('samplingFrame')), frame = item.frame;
        piece.setTexture(item.texture.key, raw.name).setPosition(item.x, (Math.floor(end) - offsetY) / zoom - index / zoom)
          .setScale(2, 1 / zoom).setDepth(item.depth + (i ? 0.0004 : 0.0003)).setVisible(true).setCrop(this.croppedTileStarts.has(item) ? 0.01 : 0, index, this.croppedTileStarts.has(item) ? 31.99 : 32, 1);
        const crop = (piece as unknown as { _crop: { u0: number; u1: number } })._crop;
        crop.u0 += frame.u0 - raw.u0; crop.u1 += frame.u0 - raw.u0;
      }
    }
  }

  private updateOrderedTileEdges(): void {
    if (this.orderedTileEdgeKey === this.tileSamplingKey) return;
    this.orderedTileEdgeKey = this.tileSamplingKey;
    for (const item of this.verticalCroppedStarts) item.setCrop();
    this.verticalCroppedStarts.clear();
    for (const item of this.croppedTileStarts) item.setCrop();
    this.croppedTileStarts.clear();
    for (const pieces of this.orderedTileEdges.values()) for (const piece of pieces) piece.setVisible(false);
    const camera = this.cameras.main, zoom = camera.zoom, offsetX = Math.round(-camera.scrollX * zoom);
    const tiles = this.worldItems.filter((item): item is Phaser.GameObjects.Image => item instanceof Phaser.GameObjects.Image && ['tiles', 'water', 'waterTop'].includes(item.texture.key) && item.visible);
    const lookup = new Map(tiles.map(item => [`${item.getData('worldX')}:${item.y}`, item]));
    for (const left of tiles) {
      const right = lookup.get(`${left.getData('worldX') + 64}:${left.y}`);
      const end = (left.x + 64) * zoom + offsetX;
      if (!right || right.texture.key !== 'tiles' || (left.texture.key !== 'tiles' && (left.isCropped || right.isCropped)) || Math.abs(end - Math.floor(end) - 0.5) >= 1e-8) continue;
      const rraw = right.texture.get(right.getData('samplingFrame')), rf = right.frame;
      right.setCrop(0.01, 0, 31.99, 32);
      const rc = (right as unknown as { _crop: { u0: number; u1: number; v0: number; v1: number } })._crop;
      rc.u0 += rf.u0 - rraw.u0; rc.u1 += rf.u0 - rraw.u0;
      rc.v0 += rf.v0 - rraw.v0; rc.v1 += rf.v0 - rraw.v0;
      this.croppedTileStarts.add(right);
      let pieces = this.orderedTileEdges.get(left);
      if (!pieces) {
        pieces = [this.image(0, 0, left.texture.key), this.image(0, 0, right.texture.key)];
        this.orderedTileEdges.set(left, pieces);
      }
      for (let i = 0; i < 2; i++) {
        const item = i ? right : left, index = i ? 0 : 31, piece = pieces[i];
        const raw = item.texture.get(item.texture.key === 'waterTop' ? this.waterFrame : item.getData('samplingFrame')), frame = item.frame;
        piece.setTexture(item.texture.key, raw.name).setPosition((Math.floor(end) - offsetX) / zoom - index / zoom, item.y)
          .setScale(1 / zoom, 2).setDepth(item.depth + (i ? 0.0002 : 0.0001)).setVisible(true).setCrop(index, 0, 1, 32);
        const crop = (piece as unknown as { _crop: { v0: number; v1: number } })._crop;
        crop.v0 += frame.v0 - raw.v0; crop.v1 += frame.v0 - raw.v0;
      }
    }
  }

  private updateTileEdges(): void {
    if (this.tileEdgeKey === this.tileSamplingKey) return;
    this.tileEdgeKey = this.tileSamplingKey;
    const camera = this.cameras.main, zoom = camera.zoom, offsetX = Math.round(-camera.scrollX * zoom);
    for (const item of this.worldItems) {
      if (!(item instanceof Phaser.GameObjects.Image) || item.texture.key !== 'tiles') continue;
      const column = item.getData('worldX') / 64, row = item.y / 64;
      const end = (item.x + 64) * zoom + offsetX;
      let edge = this.tileEdges.get(item);
      if (item.visible && this.level.tiles[row]?.[column + 1] === 11 && Math.abs(end - Math.floor(end) - 0.5) < 1e-8) {
        const texture = item.texture, raw = texture.get(item.getData('samplingFrame')), frame = item.frame;
        if (!edge) { edge = this.image(0, 0, texture.key); this.tileEdges.set(item, edge); }
        edge.setTexture(texture.key, raw.name).setPosition((Math.floor(end) - offsetX) / zoom - 31 / zoom, item.y)
          .setScale(1 / zoom, 2).setDepth(item.depth + 0.0002).setVisible(true).setCrop(31, 0, 1, 32);
        const crop = (edge as unknown as { _crop: { v0: number; v1: number } })._crop;
        crop.v0 += frame.v0 - raw.v0; crop.v1 += frame.v0 - raw.v0;
      } else edge?.setVisible(false);
    }
  }



  private updateWaterTopEdges(): void {
    if (this.waterTopEdgeKey === this.tileSamplingKey) return;
    this.waterTopEdgeKey = this.tileSamplingKey;
    const camera = this.cameras.main, zoom = camera.zoom;
    const offsetX = Math.round(-camera.scrollX * zoom), offsetY = Math.round(-camera.scrollY * zoom);
    for (const item of this.water) {
      const column = item.getData('worldX') / 64, row = item.y / 64;
      const top = item.y * zoom + offsetY, end = (item.x + 64) * zoom + offsetX;
      let pieces = this.waterTopEdges.get(item);
      if (item.visible && this.level.tiles[row - 1]?.[column] === 11 && Math.abs(top - Math.floor(top) - 0.5) < 1e-8) {
        const texture = item.texture, raw = texture.get(this.waterFrame), frame = item.frame;
        if (!pieces) { pieces = [this.image(0, 0, texture.key), this.image(0, 0, texture.key)]; this.waterTopEdges.set(item, pieces); }
        const y = (Math.floor(top) - offsetY) / zoom, edge = pieces[0];
        edge.setTexture(texture.key, raw.name).setPosition(item.x, y).setScale(2, 1 / zoom)
          .setDepth(item.depth + 0.0003).setVisible(true).setCrop(0, 0, 32, 1);
        const crop = (edge as unknown as { _crop: { u0: number; u1: number } })._crop;
        crop.u0 += frame.u0 - raw.u0 + 0.00384 / texture.source[0].width; crop.u1 += frame.u0 - raw.u0 - 0.00384 / texture.source[0].width;
        const corner = pieces[1];
        if (this.level.tiles[row]?.[column + 1] === 48 && Math.abs(end - Math.floor(end) - 0.5) < 1e-8)
          corner.setTexture(texture.key, raw.name).setPosition((Math.floor(end) - offsetX) / zoom - 31 / zoom, y)
            .setScale(1 / zoom, 1 / zoom).setDepth(item.depth + 0.0004).setVisible(true).setCrop(31, 0, 1, 1);
        else corner.setVisible(false);
      } else if (pieces) for (const piece of pieces) piece.setVisible(false);
    }
  }

  private updateWaterHorizontalEdges(): void {
    if (this.waterHorizontalEdgeKey === this.tileSamplingKey) return;
    this.waterHorizontalEdgeKey = this.tileSamplingKey;
    const camera = this.cameras.main, zoom = camera.zoom, offsetX = Math.round(-camera.scrollX * zoom);
    for (const item of this.worldItems) {
      if (!(item instanceof Phaser.GameObjects.Image) || (item.texture.key !== 'water' && item.texture.key !== 'waterTop')) continue;
      const column = item.getData('worldX') / 64, row = item.y / 64;
      const end = (item.x + 64) * zoom + offsetX, type = item.texture.key === 'water' ? 49 : 48;
      let edge = this.waterHorizontalEdges.get(item);
      if (item.visible && this.level.tiles[row]?.[column + 1] === type && Math.abs(end - Math.floor(end) - 0.5) < 1e-8) {
        const texture = item.texture, raw = texture.get(type === 49 ? '__BASE' : this.waterFrame), frame = item.frame;
        if (!edge) { edge = this.image(0, 0, texture.key); this.waterHorizontalEdges.set(item, edge); }
        edge.setTexture(texture.key, raw.name).setPosition((Math.floor(end) - offsetX) / zoom - 31 / zoom, item.y)
          .setScale(1 / zoom, 2).setDepth(item.depth + 0.0001).setVisible(true).setCrop(31, 0, 1, 32);
        const crop = (edge as unknown as { _crop: { v0: number; v1: number } })._crop;
        crop.v0 += frame.v0 - raw.v0; crop.v1 += frame.v0 - raw.v0;
      } else edge?.setVisible(false);
    }
  }

  private updateWaterEdges(): void {
    if (this.waterEdgeKey === this.tileSamplingKey) return;
    this.waterEdgeKey = this.tileSamplingKey;
    const camera = this.cameras.main, zoom = camera.zoom;
    const offsetY = Math.round(-camera.scrollY * zoom);
    const tied = (position: number) => Math.abs(position - Math.floor(position) - 0.5) < 1e-8;
    for (const item of this.worldItems) {
      if (!(item instanceof Phaser.GameObjects.Image) || item.texture.key !== 'water') continue;
      const column = item.getData('worldX') / 64, row = item.y / 64;
      const upper = row > 0 && this.level.tiles[row - 1]?.[column] === 49;
      const lower = this.level.tiles[row + 1]?.[column] === 49;
      const start = item.y * zoom + offsetY, end = (item.y + 64) * zoom + offsetY;
      const raw = item.texture.get('__BASE'), frame = item.frame;
      if (item.visible && upper && tied(start)) {
        item.setCrop(0, 0.01, 32, 31.99);
        const crop = (item as unknown as { _crop: { u0: number; u1: number; v0: number; v1: number } })._crop;
        crop.u0 += frame.u0 - raw.u0; crop.u1 += frame.u0 - raw.u0;
        crop.v0 += frame.v0 - raw.v0; crop.v1 += frame.v0 - raw.v0;
      } else item.setCrop();
      let edge = this.waterEdges.get(item);
      if (item.visible && lower && tied(end)) {
        if (!edge) { edge = this.image(0, 0, 'water'); this.waterEdges.set(item, edge); }
        edge.setPosition(item.x, (Math.floor(end) - offsetY) / zoom - 31 / zoom)
          .setScale(2, 1 / zoom).setDepth(item.depth + 0.0002).setFrame('__BASE').setVisible(true).setCrop(0, 31, 32, 1);
        const crop = (edge as unknown as { _crop: { u0: number; u1: number; v0: number; v1: number } })._crop;
        crop.u0 += frame.u0 - raw.u0; crop.u1 += frame.u0 - raw.u0;
        crop.v0 += frame.v0 - raw.v0; crop.v1 += frame.v0 - raw.v0;
      } else edge?.setVisible(false);
    }
  }

  private updateTileSampling(): void {
    const camera = this.cameras.main, zoom = camera.zoom, size = this.scale.gameSize;
    const offsetX = Math.round(-camera.scrollX * zoom), offsetY = Math.round(-camera.scrollY * zoom);
    const key = `${this.offset}:${zoom}:${size.width}:${size.height}:${offsetX}:${offsetY}:${this.waterFrame}`;
    if (key === this.tileSamplingKey) return;
    this.tileSamplingKey = key;
    const columns = new Map<number, boolean>(), rows = new Map<number, boolean>();
    const biased = (position: number, offset: number, screenSize: number, cache: Map<number, boolean>) => {
      if (!cache.has(position)) cache.set(position, shouldBiasImageAxis(position, offset, screenSize, zoom));
      return cache.get(position)!;
    };
    const raisedColumns = new Map<number, boolean>(), raisedRows = new Map<number, boolean>();
    const raised = (position: number, offset: number, screenSize: number, cache: Map<number, boolean>) => {
      if (!cache.has(position)) cache.set(position, shouldRaiseImageAxis(position, offset, screenSize, zoom, 32, 32));
      return cache.get(position)!;
    };
    const splitColumns = new Map<number, ReturnType<typeof splitImageAxis>>();
    const splitRows = new Map<number, ReturnType<typeof splitImageAxis>>();
    const splitAt = (position: number, offset: number, screenSize: number, cache: Map<number, ReturnType<typeof splitImageAxis>>) => {
      if (!cache.has(position)) cache.set(position, splitImageAxis(position, offset, screenSize, zoom));
      return cache.get(position);
    };
    for (const item of this.worldItems) {
      if (!(item instanceof Phaser.GameObjects.Image)) continue;
      const frameNumber = item.texture.key === 'waterTop' ? this.waterFrame : item.getData('samplingFrame') as number | string | undefined;
      if (frameNumber === undefined) continue;
      const bx = biased(item.getData('worldX') - this.offset, offsetX, size.width, columns) ? -1 : raised(item.getData('worldX') - this.offset, offsetX, size.width, raisedColumns) ? 1 : 0;
      const by = biased(item.y, offsetY, size.height, rows) ? -1 : raised(item.y, offsetY, size.height, raisedRows) ? 1 : 0;
      const splitX = bx ? undefined : splitAt(item.x, offsetX, size.width, splitColumns);
      const splitY = by ? undefined : splitAt(item.y, offsetY, size.height, splitRows);
      const split = splitX && !splitY ? splitX : splitY && !splitX ? splitY : undefined;
      const horizontal = !!splitX && !splitY;
      let pieces = this.tilePieces.get(item);
      if (split) {
        if (!pieces) {
          pieces = [this.image(item.x, item.y, item.texture.key), this.image(item.x, item.y, item.texture.key)];
          this.tilePieces.set(item, pieces);
        }
        const texture = item.texture, source = texture.source[0];
        for (let i = 0; i < 2; i++) {
          const piece = pieces[i], start = i ? split.cut : 0, extent = i ? 32 - split.cut : split.cut;
          piece.setTexture(texture.key, frameNumber).setPosition(item.x, item.y).setDisplaySize(64, 64).setDepth(item.depth).setVisible(true);
          if (horizontal) piece.setCrop(start, 0, extent, 32); else piece.setCrop(0, start, 32, extent);
          // Phaser computes cropped UVs independently from frame UVs.
          const crop = (piece as unknown as { _crop: { u0: number; u1: number; v0: number; v1: number } })._crop;
          const dx = (horizontal ? (i ? split.after : split.before) : bx) * 0.00384 / source.width;
          const dy = (horizontal ? by : (i ? split.after : split.before)) * 0.00384 / source.height;
          crop.u0 += dx; crop.u1 += dx; crop.v0 += dy; crop.v1 += dy;
        }
        item.setFrame(frameNumber).setVisible(false);
        continue;
      }
      if (pieces) for (const piece of pieces) piece.setVisible(false);
      item.setVisible(true);
      if (!bx && !by) { item.setFrame(frameNumber); continue; }
      // shortcut: adjusts only safe boundaries; other sprite sampling still differs from Java.
      const texture = item.texture;
      const frameKey = `java-bias-${frameNumber}-${Number(bx)}-${Number(by)}`;
      if (!texture.has(frameKey)) {
        const frame = texture.get(frameNumber);
        const copy = texture.add(frameKey, 0, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight);
        if (!copy) continue;
        const source = texture.source[0];
        if (bx) { copy.u0 += bx * 0.00384 / source.width; copy.u1 += bx * 0.00384 / source.width; }
        if (by) { copy.v0 += by * 0.00384 / source.height; copy.v1 += by * 0.00384 / source.height; }
      }
      item.setFrame(frameKey);
    }
    const spikes = this.textures.get('trap_atlas');
    for (const [object, image] of this.objectImages) {
      if (!('type' in object) || object.type !== 4) continue;
      const bx = biased(image.x, offsetX, size.width, columns);
      const by = biased(image.y, offsetY, size.height, rows);
      if (!bx && !by) { image.setFrame('__BASE'); continue; }
      const frameKey = `java-bias-${Number(bx)}-${Number(by)}`;
      if (!spikes.has(frameKey)) {
        const copy = spikes.add(frameKey, 0, 0, 0, 32, 32);
        if (!copy) continue;
        if (bx) { copy.u0 -= 0.00384 / 32; copy.u1 -= 0.00384 / 32; }
        if (by) { copy.v0 -= 0.00384 / 32; copy.v1 -= 0.00384 / 32; }
      }
      image.setFrame(frameKey);
    }
    const images = [...this.bigClouds, ...this.smallClouds];
    if (this.statusBar?.scene) images.push(this.statusBar);
    for (const item of this.menuItems) if (item instanceof Phaser.GameObjects.Image && ['background_menu', 'options_background', 'menu_background'].includes(item.texture.key)) images.push(item);
    for (const item of this.overlayItems) if (item instanceof Phaser.GameObjects.Image && ['pause_menu', 'death_screen', 'completed_sprite', 'game_completed'].includes(item.texture.key)) images.push(item);
    for (const image of images) {
      const texture = image.texture, source = texture.source[0], width = source.width, height = source.height;
      const bx = shouldBiasImageAxis(image.x, offsetX, size.width, zoom, width, height) ? -1 : (image === this.statusBar || ['background_menu', 'options_background', 'menu_background', 'pause_menu', 'death_screen', 'completed_sprite', 'game_completed'].includes(image.texture.key)) && shouldRaiseImageAxis(image.x, offsetX, size.width, zoom, width, height) ? 1 : 0;
      const by = shouldBiasImageAxis(image.y, offsetY, size.height, zoom, height, width) ? -1 : (image === this.statusBar || ['background_menu', 'options_background', 'menu_background', 'pause_menu', 'death_screen', 'completed_sprite', 'game_completed'].includes(image.texture.key)) && shouldRaiseImageAxis(image.y, offsetY, size.height, zoom, height, width) ? 1 : 0;
      const cloud = image.texture.key === 'big_clouds' || image.texture.key === 'small_clouds';
      const sx = cloud && !bx ? splitImageAxis(image.x, offsetX, size.width, zoom, width, height) : undefined;
      const sy = cloud && !by ? splitImageAxis(image.y, offsetY, size.height, zoom, height, width) : undefined;
      const split = sx && !sy ? sx : sy && !sx ? sy : undefined, horizontal = !!sx && !sy;
      let pieces = this.tilePieces.get(image);
      if (split) {
        if (!pieces) {
          pieces = [this.image(image.x, image.y, texture.key), this.image(image.x, image.y, texture.key)];
          this.tilePieces.set(image, pieces);
        }
        for (let i = 0; i < 2; i++) {
          const piece = pieces[i], start = i ? split.cut : 0;
          const extent = i ? (horizontal ? width : height) - split.cut : split.cut;
          piece.setTexture(texture.key).setPosition(image.x, image.y).setDisplaySize(width * 2, height * 2).setDepth(image.depth).setVisible(true);
          if (horizontal) piece.setCrop(start, 0, extent, height); else piece.setCrop(0, start, width, extent);
          const crop = (piece as unknown as { _crop: { u0: number; u1: number; v0: number; v1: number } })._crop;
          const dx = (horizontal ? (i ? split.after : split.before) : bx) * 0.00384 / width;
          const dy = (horizontal ? by : (i ? split.after : split.before)) * 0.00384 / height;
          crop.u0 += dx; crop.u1 += dx; crop.v0 += dy; crop.v1 += dy;
        }
        image.setFrame('__BASE').setVisible(false);
        continue;
      }
      if (pieces) for (const piece of pieces) piece.setVisible(false);
      if (cloud) image.setVisible(true);
      if (!bx && !by) { image.setFrame('__BASE'); continue; }
      const strongY = image === this.statusBar && by === -1 && shouldBiasImageAxis(image.y, offsetY, size.height, zoom, height, width, false, 0.018);
      const frameKey = `java-bias-${Number(bx)}-${Number(by)}-${Number(strongY)}`;
      if (!texture.has(frameKey)) {
        const copy = texture.add(frameKey, 0, 0, 0, width, height);
        if (!copy) continue;
        if (bx) { copy.u0 += bx * 0.00384 / width; copy.u1 += bx * 0.00384 / width; }
        if (by) { const bias = by * (strongY ? 0.01784 : 0.00384) / height; copy.v0 += bias; copy.v1 += bias; }
      }
      image.setFrame(frameKey);
    }
  }
}

new Phaser.Game({ type: Phaser.AUTO, parent: 'game', width: WIDTH, height: HEIGHT, pixelArt: true, backgroundColor: '#eeeeee',
  fps: { smoothStep: false },
  scale: { mode: Phaser.Scale.RESIZE }, scene: GameScene });
