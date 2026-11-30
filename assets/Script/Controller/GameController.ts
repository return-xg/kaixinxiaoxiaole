import { _decorator, Component, Node, AudioSource, find, Canvas, UITransform, Vec3, Label, Color, Graphics, director, Widget, view, sys, BlockInputEvents, UIOpacity, debug } from 'cc';
const { ccclass, property } = _decorator;

import { CardGameModel, CardGameEvents } from "../Model/CardGameModel";
import { LevelConfigService } from "../Model/Level/LevelConfig";
import { LevelSession } from "../Model/Level/LevelSession";
import { LevelProgress } from "../Model/Level/LevelProgress";
import { GridView } from '../View/GridView';
import CardModel from '../Model/CardModel';
import { LevelSelectController } from './LevelSelectController';
import { ThemeManager } from '../Utils/ThemeManager';

/**
 * 《抓鸭啦》玩法控制器：卡牌堆叠 + 点击收集 + 凑三消除
 * 点击入口 pickCard -> Model.pickCard；动画全部由 Model 事件驱动 View 播放
 */
@ccclass('GameController')
export class GameController extends Component {
    @property(Node)
    public grid: Node | null = null;

    @property(AudioSource)
    public audioSource: AudioSource | null = null;

    private gameModel: CardGameModel | null = null;
    private levelId: number = 1;
    private isLevelEnded: boolean = false;
    // 顶部纯文字信息（参考图：第X关/关卡名/得分/剩余+倒计时/斜体副标题）
    private topInfoNode: Node | null = null;
    private levelTitleLabel: Label | null = null;
    private levelNameLabel: Label | null = null;
    private scoreLabel: Label | null = null;
    private remainLabel: Label | null = null;
    /** 关卡剩余时间（秒），归零判负；延时道具 +30s */
    private remainingTime: number = 180;
    // 底部道具栏（提示/洗牌/撤销/延时，每项默认 1 次）
    private propBarNode: Node | null = null;
    private propCounts: { [key: string]: number } = { hint: 1, shuffle: 1, undo: 1, time: 1 };
    private propCountLabels: Map<string, Label> = new Map();
    private propOpacities: Map<string, UIOpacity> = new Map();
    private resultPanel: Node | null = null;
    private resultLabel: Label | null = null;
    private resultStarsLabel: Label | null = null;
    private displayedScore: number = 0;

    private isPaused: boolean = false;
    private pauseButton: Node | null = null;
    private pausePanel: Node | null = null;
    private volumeLabel: Label | null = null;
    private volume: number = 1;

    /** 关卡名（鸭塘主题风格，参考图第 1 关为「新手鸭塘」） */
    private static readonly LEVEL_NAMES: string[] = ['新手鸭塘', '青草塘', '荷叶湾', '芦苇荡', '莲花池', '月牙湖', '天鹅湖'];
    /** 道具定义顺序与参考图一致：提示/洗牌/撤销/延时 */
    private static readonly PROP_DEFS: Array<{ key: string, name: string }> = [
        { key: 'hint', name: '提示' },
        { key: 'shuffle', name: '洗牌' },
        { key: 'undo', name: '撤销' },
        { key: 'time', name: '延时' },
    ];

    onLoad(): void {
        // 关闭引擎自带性能统计面板（预览模式默认开启，会在画面上叠加 FPS/Texture Memory 等乱码文字）
        const debugApi = debug as any;
        if (debugApi && typeof debugApi.setDisplayStats === 'function') {
            debugApi.setDisplayStats(false);
        }

        // 启动时加载主题（换皮入口：'Duck'/'Cat'/'Fruit'...）
        ThemeManager.getInstance().setTheme('Duck');

        this.levelId = LevelSession.getSelectedLevelId(1);
        // 延迟到 Canvas 完成屏幕对齐后再初始化，确保 view.getVisibleSize() 返回真实值
        this.scheduleOnce(() => this.initLevel(this.levelId), 0.05);

        // Find audio source from scene
        const gameSceneNode = find('Canvas/GameScene');
        if (gameSceneNode) {
            this.audioSource = gameSceneNode.getComponent(AudioSource);
        }

        this.restoreVolume();
        this.hideLegacyTopUI();
        this.ensurePauseButton();
        // 参考图 UI：顶部纯文字关卡信息 + 道具栏 + 左上每日签礼/右上头像
        this.ensureTopInfo();
        this.ensurePropBar();
        this.ensureDailyGift();
    }

    private loadLevelSceneWithBootstrap(): void {
        director.loadScene('Level', () => {
            const scene = director.getScene();
            if (!scene) return;
            let rootNode = scene.getChildByName('LevelRoot');
            if (!rootNode) {
                rootNode = new Node('LevelRoot');
                scene.addChild(rootNode);
            }
            if (!rootNode.getComponent(LevelSelectController)) {
                rootNode.addComponent(LevelSelectController);
            }
        });
    }

    private hideLegacyTopUI(): void {
        const scene = director.getScene();
        if (!scene) return;
        const canvas = scene.getComponentInChildren(Canvas);
        if (!canvas) return;

        const canvasNode = canvas.node;
        const labels = canvasNode.getComponentsInChildren(Label);
        for (const label of labels) {
            const text = (label.string || '').trim();
            if (text === '音乐播放/暂停' || text === '返回') {
                // Prefer disabling the container node to remove the whole legacy control.
                const container = label.node.parent && label.node.parent !== canvasNode ? label.node.parent : label.node;
                container.active = false;
            }
        }
    }

    private restoreVolume(): void {
        const raw = sys.localStorage.getItem('volume');
        const v = raw ? Number(raw) : 1;
        this.volume = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
        this.applyVolume(this.volume);
    }

    private applyVolume(v: number): void {
        const scene = director.getScene();
        if (!scene) return;
        const sources = scene.getComponentsInChildren(AudioSource);
        sources.forEach((s) => {
            s.volume = v;
        });
    }

    private setPaused(paused: boolean): void {
        this.isPaused = paused;
        const gridView = this.grid?.getComponent(GridView);
        gridView?.setPaused(paused);
    }

    private ensurePauseButton(): void {
        const scene = director.getScene();
        if (!scene) return;
        const canvas = scene.getComponentInChildren(Canvas);
        if (!canvas) return;
        const canvasNode = canvas.node;

        if (this.pauseButton && this.pauseButton.isValid) return;

        const btn = new Node('PauseButton');
        canvasNode.addChild(btn);
        btn.setPosition(new Vec3(0, 0, 0));
        const ui = btn.addComponent(UITransform);
        ui.setContentSize(60, 60);
        const widget = btn.addComponent(Widget);
        widget.isAlignTop = true;
        widget.isAlignRight = true;
        widget.top = 18;
        widget.right = 18;
        widget.target = canvasNode;

        const bg = btn.addComponent(Graphics);
        // 底部投影层，模拟柔和阴影
        bg.fillColor = new Color(150, 205, 185, 180);
        bg.roundRect(-30, -36, 60, 72, 16);
        bg.fill();
        bg.fillColor = new Color(255, 250, 240, 235);
        bg.roundRect(-30, -30, 60, 60, 14);
        bg.fill();
        bg.strokeColor = new Color(255, 255, 255, 120);
        bg.lineWidth = 2;
        bg.roundRect(-30, -30, 60, 60, 14);
        bg.stroke();

        const icon = new Node('Icon');
        btn.addChild(icon);
        icon.setPosition(new Vec3(0, 0, 0));
        const ig = icon.addComponent(Graphics);
        ig.fillColor = new Color(96, 150, 132, 255);
        // pause bars
        ig.roundRect(-12, -14, 8, 28, 2);
        ig.roundRect(4, -14, 8, 28, 2);
        ig.fill();

        btn.on(Node.EventType.TOUCH_END, () => {
            this.showPausePanel(true);
        });

        this.pauseButton = btn;
    }

    private createPanelButton(parent: Node, name: string, y: number, text: string, iconDrawer: (g: Graphics) => void): Node {
        const btn = new Node(name);
        parent.addChild(btn);
        btn.setPosition(new Vec3(0, y, 0));
        const ui = btn.addComponent(UITransform);
        ui.setContentSize(360, 66);
        const bg = btn.addComponent(Graphics);
        bg.fillColor = new Color(168, 232, 207, 235);
        bg.roundRect(-180, -33, 360, 66, 14);
        bg.fill();
        bg.strokeColor = new Color(120, 200, 180, 170);
        bg.lineWidth = 2;
        bg.roundRect(-180, -33, 360, 66, 14);
        bg.stroke();

        const iconNode = new Node('Icon');
        btn.addChild(iconNode);
        iconNode.setPosition(new Vec3(-130, 0, 0));
        const ig = iconNode.addComponent(Graphics);
        ig.fillColor = new Color(96, 150, 132, 255);
        ig.strokeColor = new Color(96, 150, 132, 255);
        ig.lineWidth = 3;
        iconDrawer(ig);

        const labelNode = new Node('Text');
        btn.addChild(labelNode);
        labelNode.setPosition(new Vec3(-40, 0, 0));
        const label = labelNode.addComponent(Label);
        label.string = text;
        label.fontSize = 26;
        label.color = new Color(96, 130, 118, 255);
        label.horizontalAlign = Label.HorizontalAlign.LEFT;
        ThemeManager.getInstance().applyFont(label);

        return btn;
    }

    private showPausePanel(show: boolean): void {
        if (show) {
            if (!this.pausePanel) {
                this.pausePanel = this.buildPausePanel();
            }
            this.pausePanel.active = true;
            this.setPaused(true);
            return;
        }
        if (this.pausePanel) {
            this.pausePanel.active = false;
        }
        this.setPaused(false);
    }

    private buildPausePanel(): Node {
        const scene = director.getScene();
        if (!scene) {
            const n = new Node('PausePanel');
            n.active = false;
            return n;
        }
        const canvas = scene.getComponentInChildren(Canvas);
        const canvasNode = canvas?.node;
        if (!canvasNode) {
            const n = new Node('PausePanel');
            n.active = false;
            return n;
        }

        const overlay = new Node('PausePanel');
        canvasNode.addChild(overlay);
        overlay.setSiblingIndex(9999);
        overlay.setPosition(new Vec3(0, 0, 0));
        overlay.addComponent(UITransform);
        const widget = overlay.addComponent(Widget);
        widget.isAlignTop = true;
        widget.isAlignBottom = true;
        widget.isAlignLeft = true;
        widget.isAlignRight = true;
        widget.top = 0;
        widget.bottom = 0;
        widget.left = 0;
        widget.right = 0;
        widget.target = canvasNode;
        overlay.addComponent(BlockInputEvents);

        const dim = overlay.addComponent(Graphics);
        dim.fillColor = new Color(110, 160, 150, 150);
        const visible = view.getVisibleSize();
        dim.rect(-visible.width / 2, -visible.height / 2, visible.width, visible.height);
        dim.fill();

        const panel = new Node('Panel');
        overlay.addChild(panel);
        panel.setPosition(new Vec3(0, 0, 0));
        const pui = panel.addComponent(UITransform);
        pui.setContentSize(440, 500);
        const pbg = panel.addComponent(Graphics);
        // 底部投影层，模拟柔和阴影
        pbg.fillColor = new Color(130, 195, 175, 160);
        pbg.roundRect(-220, -256, 440, 512, 18);
        pbg.fill();
        pbg.fillColor = new Color(255, 252, 242, 248);
        pbg.roundRect(-220, -250, 440, 500, 18);
        pbg.fill();
        pbg.strokeColor = new Color(120, 200, 180, 170);
        pbg.lineWidth = 2;
        pbg.roundRect(-220, -250, 440, 500, 18);
        pbg.stroke();

        const titleNode = new Node('Title');
        panel.addChild(titleNode);
        titleNode.setPosition(new Vec3(0, 200, 0));
        const title = titleNode.addComponent(Label);
        title.string = '已暂停';
        title.fontSize = 34;
        title.color = new Color(96, 130, 118, 255);
        ThemeManager.getInstance().applyFont(title);

        // Volume row
        const volRow = new Node('VolumeRow');
        panel.addChild(volRow);
        volRow.setPosition(new Vec3(0, 125, 0));
        volRow.addComponent(UITransform).setContentSize(420, 60);

        const volIcon = new Node('VolumeIcon');
        volRow.addChild(volIcon);
        volIcon.setPosition(new Vec3(-170, 0, 0));
        const vg = volIcon.addComponent(Graphics);
        vg.fillColor = new Color(96, 150, 132, 255);
        vg.strokeColor = new Color(96, 150, 132, 255);
        vg.lineWidth = 3;
        // speaker
        vg.moveTo(-10, -8);
        vg.lineTo(-2, -8);
        vg.lineTo(8, -16);
        vg.lineTo(8, 16);
        vg.lineTo(-2, 8);
        vg.lineTo(-10, 8);
        vg.close();
        vg.fill();
        vg.stroke();
        // waves
        vg.arc(10, 0, 10, -0.8, 0.8, false);
        vg.stroke();

        const volTextNode = new Node('VolumeText');
        volRow.addChild(volTextNode);
        volTextNode.setPosition(new Vec3(-70, 0, 0));
        const volText = volTextNode.addComponent(Label);
        volText.string = '音量';
        volText.fontSize = 26;
        volText.color = new Color(96, 130, 118, 255);
        volText.horizontalAlign = Label.HorizontalAlign.LEFT;

        const minusBtn = new Node('VolMinus');
        volRow.addChild(minusBtn);
        minusBtn.setPosition(new Vec3(90, 0, 0));
        minusBtn.addComponent(UITransform).setContentSize(56, 56);
        const mg = minusBtn.addComponent(Graphics);
        mg.fillColor = new Color(168, 232, 207, 235);
        mg.roundRect(-28, -28, 56, 56, 14);
        mg.fill();
        mg.strokeColor = new Color(120, 200, 180, 170);
        mg.lineWidth = 2;
        mg.roundRect(-28, -28, 56, 56, 14);
        mg.stroke();
        const minusIcon = new Node('Icon');
        minusBtn.addChild(minusIcon);
        const mig = minusIcon.addComponent(Graphics);
        mig.strokeColor = new Color(96, 150, 132, 255);
        mig.lineWidth = 5;
        mig.moveTo(-12, 0);
        mig.lineTo(12, 0);
        mig.stroke();

        const plusBtn = new Node('VolPlus');
        volRow.addChild(plusBtn);
        plusBtn.setPosition(new Vec3(160, 0, 0));
        plusBtn.addComponent(UITransform).setContentSize(56, 56);
        const pg = plusBtn.addComponent(Graphics);
        pg.fillColor = new Color(168, 232, 207, 235);
        pg.roundRect(-28, -28, 56, 56, 14);
        pg.fill();
        pg.strokeColor = new Color(120, 200, 180, 170);
        pg.lineWidth = 2;
        pg.roundRect(-28, -28, 56, 56, 14);
        pg.stroke();
        const plusIcon = new Node('Icon');
        plusBtn.addChild(plusIcon);
        const pig = plusIcon.addComponent(Graphics);
        pig.strokeColor = new Color(96, 150, 132, 255);
        pig.lineWidth = 5;
        pig.moveTo(-12, 0);
        pig.lineTo(12, 0);
        pig.stroke();
        pig.moveTo(0, -12);
        pig.lineTo(0, 12);
        pig.stroke();

        const percentNode = new Node('VolumePercent');
        volRow.addChild(percentNode);
        percentNode.setPosition(new Vec3(20, -40, 0));
        const percent = percentNode.addComponent(Label);
        percent.fontSize = 20;
        percent.color = new Color(96, 130, 118, 255);
        this.volumeLabel = percent;
        this.refreshVolumeLabel();

        minusBtn.on(Node.EventType.TOUCH_END, () => {
            this.setVolume(this.volume - 0.1);
        });
        plusBtn.on(Node.EventType.TOUCH_END, () => {
            this.setVolume(this.volume + 0.1);
        });

        // Buttons
        const btnHome = this.createPanelButton(panel, 'BtnHome', 0, '返回主页', (g) => {
            // house
            g.moveTo(-12, -2);
            g.lineTo(0, 12);
            g.lineTo(12, -2);
            g.stroke();
            g.rect(-10, -18, 20, 16);
            g.stroke();
        });

        const btnRestart = this.createPanelButton(panel, 'BtnRestart', -78, '重新开始', (g) => {
            // 缺口圆环 + 箭头，表示重开
            const r = 12;
            const from = -0.45;
            const to = 5.05;
            const steps = 24;
            for (let i = 0; i <= steps; i++) {
                const a = from + (to - from) * (i / steps);
                const x = Math.cos(a) * r;
                const y = Math.sin(a) * r;
                if (i === 0) g.moveTo(x, y);
                else g.lineTo(x, y);
            }
            g.stroke();
            // 箭头（缺口右端，指向逆时针方向）
            g.moveTo(11, 9);
            g.lineTo(17, 0);
            g.lineTo(5, 3);
            g.close();
            g.fill();
        });

        const btnContinue = this.createPanelButton(panel, 'BtnContinue', -156, '继续游戏', (g) => {
            // play triangle
            g.moveTo(-6, -14);
            g.lineTo(16, 0);
            g.lineTo(-6, 14);
            g.close();
            g.fill();
        });

        btnHome.on(Node.EventType.TOUCH_END, () => {
            this.setPaused(false);
            director.loadScene('Login');
        });
        btnContinue.on(Node.EventType.TOUCH_END, () => {
            this.showPausePanel(false);
        });
        btnRestart.on(Node.EventType.TOUCH_END, () => {
            this.showPausePanel(false);
            this.initLevel(this.levelId);
        });

        overlay.active = false;
        return overlay;
    }

    private refreshVolumeLabel(): void {
        if (!this.volumeLabel) return;
        this.volumeLabel.string = `当前：${Math.round(this.volume * 100)}%`;
    }

    private setVolume(v: number): void {
        const next = Math.min(1, Math.max(0, v));
        this.volume = next;
        sys.localStorage.setItem('volume', String(next));
        this.applyVolume(next);
        this.refreshVolumeLabel();
    }

    /** 初始化卡牌关卡：生成卡牌数据并交给视图渲染 */
    private initLevel(levelId: number): void {
        this.isLevelEnded = false;
        this.displayedScore = 0;
        this.remainingTime = 180;
        this.propCounts = { hint: 1, shuffle: 1, undo: 1, time: 1 };
        this.refreshPropBar();

        this.gameModel = new CardGameModel();
        // 用实际可见区域作为布局尺寸：手机竖屏（如 390x844）比设计分辨率窄，
        // 若按 640 宽度布局，两侧卡牌会被裁出屏幕；屏幕较矮时按可用高度等比缩小卡牌
        const visible = view.getVisibleSize();
        this.gameModel.init(levelId, visible.width, visible.height);
        // 卡牌缩放由 Model 内部按同一套布局算出，View 直接复用，避免两处不一致
        const cardScale = this.gameModel.cardScale;

        if (this.grid) {
            const gridScript = this.grid.getComponent(GridView);
            if (gridScript) {
                gridScript.setController(this);
                gridScript.initBoard(this.gameModel.getCardList(), cardScale);
                gridScript.setPaused(this.isPaused);
                this.registerCardEvents(gridScript);
            } else {
                console.error("GameController.onLoad: GridView component NOT found on grid node!");
            }
        } else {
            console.error("GameController.onLoad: Grid node is NULL!");
        }

        this.updateHud();
    }

    /**
     * 点击收集入口（卡牌节点 TOUCH_END 回调）：
     * 校验后调用 Model.pickCard，后续动画由事件驱动
     */
    pickCard(cardId: number): boolean {
        if (!this.gameModel) {
            console.error("GameController.pickCard: No game model!");
            return false;
        }
        if (this.isLevelEnded || this.isPaused) {
            return false;
        }
        return this.gameModel.pickCard(cardId);
    }

    /** View 补位动画需要读取最新卡槽顺序 */
    getSlotList(): CardModel[] {
        return this.gameModel ? this.gameModel.getSlotList() : [];
    }

    /** 监听 Model 事件：转发给 View 播放动画，并驱动得分/结算 */
    private registerCardEvents(gridScript: GridView): void {
        if (!this.gameModel) {
            return;
        }
        this.gameModel.on(CardGameEvents.PICK_SUCCESS, (data: any) => {
            gridScript.handlePickSuccess(data);
        });
        this.gameModel.on(CardGameEvents.PICK_FAIL, (data: any) => {
            // 被遮挡/无效点击：轻微音效反馈即可
            if (this.audioSource) {
                // 无额外音效资源，暂不处理
            }
        });
        this.gameModel.on(CardGameEvents.ELIMINATE, (data: any) => {
            gridScript.handleEliminate(data);
        });
        this.gameModel.on(CardGameEvents.BOARD_REFRESH, (data: any) => {
            gridScript.handleBoardRefresh(data);
        });
        this.gameModel.on(CardGameEvents.UNDO, (data: any) => {
            gridScript.handleUndo(data);
        });
        this.gameModel.on(CardGameEvents.SHUFFLE, (data: any) => {
            gridScript.handleShuffle(data);
        });
        this.gameModel.on(CardGameEvents.GAME_WIN, () => {
            this.isLevelEnded = true;
            this.saveLevelProgress(true);
            this.scheduleOnce(() => this.showResultPanel(true), 0.6);
        });
        this.gameModel.on(CardGameEvents.GAME_FAIL, () => {
            this.isLevelEnded = true;
            this.saveLevelProgress(false);
            this.scheduleOnce(() => this.showResultPanel(false), 0.6);
        });
    }

    update(dt: number): void {
        this.updateScoreAnimation(dt);
        this.updateTimer(dt);
        this.updateHud();
    }

    private updateScoreAnimation(dt: number): void {
        if (!this.gameModel) return;
        const targetScore = this.gameModel.score;
        if (this.displayedScore < targetScore) {
            // Animate score increase over time
            const scoreDiff = targetScore - this.displayedScore;
            const increment = Math.max(1, Math.ceil(scoreDiff * dt * 5)); // 5 = animation speed
            this.displayedScore = Math.min(targetScore, this.displayedScore + increment);
        }
    }

    /** 倒计时：归零判定失败（延时道具可 +30s） */
    private updateTimer(dt: number): void {
        if (!this.gameModel || this.isPaused || this.isLevelEnded) return;
        this.remainingTime -= dt;
        if (this.remainingTime <= 0) {
            this.remainingTime = 0;
            this.isLevelEnded = true;
            this.saveLevelProgress(false);
            this.scheduleOnce(() => this.showResultPanel(false), 0.3);
        }
    }

    /** 通关保存 3 星进度 */
    private saveLevelProgress(isWin: boolean): void {
        if (!isWin) return;
        const progress = LevelProgress.load();
        progress.setStars(this.levelId, 3);
    }

    /** 顶部纯文字关卡信息（参考图：无面板，居中五行文字） */
    private ensureTopInfo(): void {
        if (this.topInfoNode && this.topInfoNode.isValid) return;
        const scene = director.getScene();
        if (!scene) return;
        const canvas = scene.getComponentInChildren(Canvas);
        if (!canvas) return;
        const canvasNode = canvas.node;

        const info = new Node('TopInfo');
        canvasNode.addChild(info);
        info.addComponent(UITransform).setContentSize(420, 180);
        const widget = info.addComponent(Widget);
        widget.isAlignTop = true;
        widget.isAlignHorizontalCenter = true;
        widget.top = 104;
        widget.horizontalCenter = 0;
        widget.target = canvasNode;

        const makeLabel = (name: string, y: number, fontSize: number, color: Color, italic: boolean = false): Label => {
            const n = new Node(name);
            info.addChild(n);
            n.setPosition(0, y, 0);
            const label = n.addComponent(Label);
            label.fontSize = fontSize;
            label.color = color;
            label.isItalic = italic;
            ThemeManager.getInstance().applyFont(label);
            return label;
        };

        this.levelTitleLabel = makeLabel('LevelTitle', 62, 24, new Color(85, 95, 88, 255));
        this.levelTitleLabel.string = `第 ${this.levelId} 关`;

        this.levelNameLabel = makeLabel('LevelName', 30, 34, new Color(72, 118, 95, 255));
        const names = GameController.LEVEL_NAMES;
        this.levelNameLabel.string = names[(this.levelId - 1) % names.length];

        this.scoreLabel = makeLabel('ScoreText', -4, 28, new Color(95, 140, 120, 255));
        this.scoreLabel.string = '得分 0';

        this.remainLabel = makeLabel('RemainText', -34, 20, new Color(105, 125, 115, 255));
        this.remainLabel.string = '剩余 0 张  3:00';

        const sub = makeLabel('SubTitle', -62, 18, new Color(135, 145, 138, 255), true);
        sub.string = `第 ${this.levelId} 关·池塘抓鸭`;

        this.topInfoNode = info;
    }

    /** 底部道具栏：提示/洗牌/撤销/延时，圆形图标 + 名称 + 角标次数（用完置灰） */
    private ensurePropBar(): void {
        if (this.propBarNode && this.propBarNode.isValid) return;
        const scene = director.getScene();
        if (!scene) return;
        const canvas = scene.getComponentInChildren(Canvas);
        if (!canvas) return;
        const canvasNode = canvas.node;

        const bar = new Node('PropBar');
        canvasNode.addChild(bar);
        const visible = view.getVisibleSize();
        const barH = 96;
        bar.addComponent(UITransform).setContentSize(visible.width, barH);
        const widget = bar.addComponent(Widget);
        widget.isAlignBottom = true;
        widget.isAlignHorizontalCenter = true;
        widget.bottom = 56;
        widget.horizontalCenter = 0;
        widget.target = canvasNode;

        const defs = GameController.PROP_DEFS;
        // 4 个道具按屏幕宽度均分，窄屏时自动收窄圆形按钮直径与间距
        const margin = 16;
        const gap = 12;
        const cellW = (visible.width - margin * 2 - gap * (defs.length - 1)) / defs.length;
        const radius = Math.max(24, Math.min(32, cellW * 0.42));
        for (let i = 0; i < defs.length; i++) {
            const def = defs[i];
            const btn = new Node(`Prop_${def.key}`);
            bar.addChild(btn);
            btn.setPosition((i - (defs.length - 1) / 2) * (cellW + gap), 6, 0);
            btn.addComponent(UITransform).setContentSize(radius * 2 + 8, radius * 2 + 8);
            const g = btn.addComponent(Graphics);

            // 柔和投影
            g.fillColor = new Color(140, 196, 176, 90);
            g.circle(0, -3, radius);
            g.fill();
            // 奶油底 + 金色描边
            g.fillColor = new Color(255, 251, 238, 250);
            g.circle(0, 0, radius);
            g.fill();
            g.strokeColor = new Color(226, 198, 140, 235);
            g.lineWidth = 3;
            g.circle(0, 0, radius);
            g.stroke();

            // 图标
            const iconNode = new Node('Icon');
            btn.addChild(iconNode);
            const ig = iconNode.addComponent(Graphics);
            const s = radius / 32;
            this.drawPropIcon(ig, def.key, s);

            // 名称
            const nameNode = new Node('Name');
            btn.addChild(nameNode);
            nameNode.setPosition(0, -radius - 14, 0);
            const nameLabel = nameNode.addComponent(Label);
            nameLabel.string = def.name;
            nameLabel.fontSize = 20;
            nameLabel.lineHeight = 22;
            nameLabel.color = new Color(86, 122, 108, 255);
            ThemeManager.getInstance().applyFont(nameLabel);

            // 右上角次数角标
            const countNode = new Node('CountBadge');
            btn.addChild(countNode);
            countNode.setPosition(radius * 0.72, radius * 0.72, 0);
            const badgeBg = new Node('BadgeBg');
            countNode.addChild(badgeBg);
            const badgeG = badgeBg.addComponent(Graphics);
            badgeG.fillColor = new Color(246, 205, 110, 255);
            badgeG.circle(0, 0, 15);
            badgeG.fill();
            badgeG.strokeColor = new Color(255, 255, 255, 240);
            badgeG.lineWidth = 2;
            badgeG.circle(0, 0, 15);
            badgeG.stroke();
            // 文字必须放在背景之后的子节点，否则会被同节点的 Graphics 背景覆盖
            const countTextNode = new Node('BadgeText');
            countNode.addChild(countTextNode);
            const countLabel = countTextNode.addComponent(Label);
            countLabel.string = '1';
            countLabel.fontSize = 18;
            countLabel.lineHeight = 18;
            countLabel.color = new Color(120, 84, 30, 255);
            ThemeManager.getInstance().applyFont(countLabel);
            this.propCountLabels.set(def.key, countLabel);

            this.propOpacities.set(def.key, btn.addComponent(UIOpacity));
            btn.on(Node.EventType.TOUCH_END, () => this.onPropTap(def.key));
        }
        this.propBarNode = bar;
        this.refreshPropBar();
    }

    /** 用 Graphics 绘制道具图标（提示/洗牌/撤销/延时），s 为相对 32px 的缩放 */
    private drawPropIcon(g: Graphics, key: string, s: number): void {
        const ink = new Color(96, 150, 132, 255);
        g.strokeColor = ink;
        g.fillColor = ink;
        g.lineWidth = 4 * s;
        g.lineCap = Graphics.LineCap.ROUND;

        if (key === 'hint') {
            // 灯泡：圆 + 灯座
            g.circle(0, 4 * s, 11 * s);
            g.stroke();
            g.moveTo(-6 * s, -8 * s);
            g.lineTo(6 * s, -8 * s);
            g.stroke();
            g.moveTo(-4 * s, -13 * s);
            g.lineTo(4 * s, -13 * s);
            g.stroke();
            return;
        }
        if (key === 'shuffle') {
            // 双向箭头
            g.moveTo(-13 * s, 7 * s);
            g.lineTo(12 * s, 7 * s);
            g.stroke();
            g.moveTo(7 * s, 12 * s);
            g.lineTo(12 * s, 7 * s);
            g.lineTo(7 * s, 2 * s);
            g.stroke();
            g.moveTo(13 * s, -7 * s);
            g.lineTo(-12 * s, -7 * s);
            g.stroke();
            g.moveTo(-7 * s, -2 * s);
            g.lineTo(-12 * s, -7 * s);
            g.lineTo(-7 * s, -12 * s);
            g.stroke();
            return;
        }
        if (key === 'undo') {
            // 逆时针回转箭头
            g.arc(0, 0, 11 * s, Math.PI * 0.15, Math.PI * 1.55, false);
            g.stroke();
            g.moveTo(-11 * s, 9 * s);
            g.lineTo(-13 * s, 1 * s);
            g.lineTo(-5 * s, 3 * s);
            g.close();
            g.fill();
            return;
        }
        // time：时钟
        g.circle(0, 0, 12 * s);
        g.stroke();
        g.moveTo(0, 0);
        g.lineTo(0, 7 * s);
        g.stroke();
        g.moveTo(0, 0);
        g.lineTo(6 * s, -2 * s);
        g.stroke();
    }

    /** 道具次数与置灰状态刷新 */
    private refreshPropBar(): void {
        for (const def of GameController.PROP_DEFS) {
            const label = this.propCountLabels.get(def.key);
            if (label) label.string = `${this.propCounts[def.key]}`;
            const op = this.propOpacities.get(def.key);
            if (op) op.opacity = this.propCounts[def.key] > 0 ? 255 : 110;
        }
    }

    /** 道具点击入口：扣次数，具体效果转交 Model（Model 只 emit 事件驱动 View 动画） */
    private onPropTap(key: string): void {
        if (!this.gameModel || this.isLevelEnded || this.isPaused) return;
        if (this.propCounts[key] <= 0) return;
        let used = false;
        if (key === 'hint') {
            const cardId = this.gameModel.getHintCardId();
            if (cardId !== null) {
                const gridScript = this.grid ? this.grid.getComponent(GridView) : null;
                if (gridScript) gridScript.handleHint(cardId);
                used = true;
            }
        } else if (key === 'shuffle') {
            used = this.gameModel.shuffleBoard();
        } else if (key === 'undo') {
            used = this.gameModel.undo();
        } else if (key === 'time') {
            this.remainingTime += 30;
            used = true;
        }
        if (used) {
            this.propCounts[key]--;
            this.refreshPropBar();
        }
    }

    /** 左上「每日签礼」金色胶囊按钮（装饰） */
    private ensureDailyGift(): void {
        const scene = director.getScene();
        if (!scene) return;
        const canvas = scene.getComponentInChildren(Canvas);
        if (!canvas) return;
        const canvasNode = canvas.node;

        const btn = new Node('DailyGiftBtn');
        canvasNode.addChild(btn);
        btn.addComponent(UITransform).setContentSize(180, 58);
        const widget = btn.addComponent(Widget);
        widget.isAlignTop = true;
        widget.isAlignLeft = true;
        widget.top = 64;
        widget.left = 26;
        widget.target = canvasNode;

        const g = btn.addComponent(Graphics);
        g.fillColor = new Color(252, 228, 150, 255);
        g.roundRect(-90, -29, 180, 58, 29);
        g.fill();
        g.strokeColor = new Color(205, 165, 70, 255);
        g.lineWidth = 3;
        g.roundRect(-90, -29, 180, 58, 29);
        g.stroke();

        const labelNode = new Node('Text');
        btn.addChild(labelNode);
        const label = labelNode.addComponent(Label);
        label.string = '每日签礼';
        label.fontSize = 26;
        label.color = new Color(150, 110, 50, 255);
        ThemeManager.getInstance().applyFont(label);
    }

    private updateHud(): void {
        if (!this.scoreLabel || !this.remainLabel) return;
        // 得分带增长动画；剩余卡牌与倒计时合并为一行
        this.scoreLabel.string = `得分 ${Math.floor(this.displayedScore)}`;
        if (!this.gameModel) return;
        const remain = this.gameModel.getCardList().length;
        const t = Math.max(0, Math.ceil(this.remainingTime));
        const mm = Math.floor(t / 60);
        const ss = t % 60;
        this.remainLabel.string = `剩余 ${remain} 张  ${mm}:${ss < 10 ? '0' + ss : ss}`;
    }

    private showResultPanel(isWin: boolean): void {
        const scene = director.getScene();
        if (!scene) return;
        const canvas = scene.getComponentInChildren(Canvas);
        if (!canvas) return;

        const canvasNode = canvas.node;
        if (!this.resultPanel) {
            const panel = new Node('ResultPanel');
            canvasNode.addChild(panel);
            panel.setPosition(new Vec3(0, 0, 0));
            const panelTransform = panel.addComponent(UITransform);
            panelTransform.setContentSize(520, 320);
            const bg = panel.addComponent(Graphics);
            // 底部投影层，模拟柔和阴影
            bg.fillColor = new Color(130, 195, 175, 160);
            bg.roundRect(-260, -166, 520, 332, 16);
            bg.fill();
            bg.fillColor = new Color(255, 250, 235, 245);
            bg.roundRect(-260, -160, 520, 320, 16);
            bg.fill();

            const titleNode = new Node('ResultTitle');
            panel.addChild(titleNode);
            titleNode.setPosition(new Vec3(0, 100, 0));
            const titleLabel = titleNode.addComponent(Label);
            titleLabel.fontSize = 36;
            titleLabel.color = new Color(96, 130, 118, 255);
            ThemeManager.getInstance().applyFont(titleLabel);
            this.resultLabel = titleLabel;

            const starsNode = new Node('ResultStars');
            panel.addChild(starsNode);
            starsNode.setPosition(new Vec3(0, 40, 0));
            const starsLabel = starsNode.addComponent(Label);
            starsLabel.fontSize = 30;
            starsLabel.color = new Color(255, 215, 0, 255);
            this.resultStarsLabel = starsLabel;

            const backNode = new Node('ResultBack');
            panel.addChild(backNode);
            backNode.setPosition(new Vec3(-130, -90, 0));
            const backLabel = backNode.addComponent(Label);
            backLabel.string = '返回关卡';
            backLabel.fontSize = 28;
            backLabel.color = new Color(96, 130, 118, 255);
            ThemeManager.getInstance().applyFont(backLabel);
            backNode.on(Node.EventType.TOUCH_END, () => {
                this.loadLevelSceneWithBootstrap();
            });

            const nextNode = new Node('ResultNext');
            panel.addChild(nextNode);
            nextNode.setPosition(new Vec3(130, -90, 0));
            const nextLabel = nextNode.addComponent(Label);
            nextLabel.string = '下一关';
            nextLabel.fontSize = 28;
            nextLabel.color = new Color(96, 130, 118, 255);
            ThemeManager.getInstance().applyFont(nextLabel);
            nextNode.on(Node.EventType.TOUCH_END, async () => {
                const nextId = this.levelId + 1;
                const nextConfig = await LevelConfigService.getById(nextId);
                if (!nextConfig) {
                    this.loadLevelSceneWithBootstrap();
                    return;
                }
                LevelSession.setSelectedLevelId(nextId);
                director.loadScene('Game');
            });

            // 重新开始：重玩当前关卡（失败面板专用）
            const restartNode = new Node('ResultRestart');
            panel.addChild(restartNode);
            restartNode.setPosition(new Vec3(130, -90, 0));
            const restartLabel = restartNode.addComponent(Label);
            restartLabel.string = '重新开始';
            restartLabel.fontSize = 28;
            restartLabel.color = new Color(96, 130, 118, 255);
            ThemeManager.getInstance().applyFont(restartLabel);
            restartNode.on(Node.EventType.TOUCH_END, () => {
                director.loadScene('Game');
            });

            this.resultPanel = panel;
        }

        if (this.resultLabel) {
            this.resultLabel.string = isWin ? '池塘清空成功！' : '卡槽已满，挑战失败';
        }

        // 胜利显示"下一关"，失败显示"重新开始"
        const nextBtn = this.resultPanel.getChildByName('ResultNext');
        if (nextBtn) nextBtn.active = isWin;
        const restartBtn = this.resultPanel.getChildByName('ResultRestart');
        if (restartBtn) restartBtn.active = !isWin;

        if (this.resultStarsLabel) {
            this.resultStarsLabel.string = isWin ? '★★★' : '☆☆☆';
        }

        if (this.resultPanel) {
            this.resultPanel.active = true;
        }
    }

}
