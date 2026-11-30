import { _decorator, Component, Node, Vec3, v3, tween, UITransform, Graphics, Color, Label, UIOpacity, Sprite, view, Mask } from 'cc';
const { ccclass, property } = _decorator;

import { CARD_WIDTH, CARD_HEIGHT, SLOT_COUNT, SLOT_GAP, SLOT_WIDTH, SLOT_HEIGHT, computeBoardLayout } from '../Model/ConstValue';
import { AudioUtils } from "../Utils/AudioUtils";
import { ThemeManager } from '../Utils/ThemeManager';
import CardModel from '../Model/CardModel';
import { CardView } from './CardView';
import { CardGameEvents } from '../Model/CardGameModel';

/**
 * 卡牌堆叠视图（《抓鸭啦》玩法，替代原三消棋盘视图）：
 * - 每张卡牌一个节点，点击可收集（被遮挡 isBlocked 的卡置灰且不响应）
 * - 点击后卡牌 Tween 飞向底部卡槽；凑三消除后卡槽卡牌平滑补位
 * - 动画由 Controller 转发 Model 事件驱动（PICK_SUCCESS / ELIMINATE / BOARD_REFRESH）
 */
@ccclass('GridView')
export class GridView extends Component {
    @property(AudioUtils)
    public audioUtils: AudioUtils | null = null;

    private controller: any = null;
    private cardNodes: Map<number, Node> = new Map();
    private cardLayer: Node | null = null;
    private slotLayer: Node | null = null;
    private decorLayer: Node | null = null;
    private paused: boolean = false;
    private slotBaseY: number = -430;
    /** 卡槽间距（按屏幕宽度自适应，窄屏时收窄避免两侧超出屏幕） */
    private slotGap: number = SLOT_GAP;
    /** 卡槽内卡牌的缩放比例（相对场上卡牌） */
    private slotCardScale: number = 0.5;
    /** 卡牌整体缩放（屏幕较矮时缩小，保证三行不挤压） */
    private cardScale: number = 1;
    /** 本关场上卡牌总数（用于与棋盘共用同一套布局计算） */
    private totalCards: number = 21;

    public setPaused(paused: boolean): void {
        this.paused = paused;
    }

    /**
     * 运行时强制清理模板遗留状态（场景文件可能被编辑器回存覆盖，运行时兜底）：
     * - 移除三消模板遗留的 cc.Mask（会把全部子内容裁剪到 630x630，导致背景/卡牌被裁成一小块）
     * - 移除 Grid 节点上多余的 cc.Graphics 渲染组件
     * - Grid 归位到屏幕中心 (0,0)、锚点 (0.5,0.5)
     */
    protected onLoad(): void {
        const legacyMask = this.node.getComponent(Mask);
        if (legacyMask) legacyMask.destroy();
        const legacyGraphics = this.node.getComponent(Graphics);
        if (legacyGraphics) legacyGraphics.destroy();
        const ut = this.node.getComponent(UITransform);
        if (ut) ut.setAnchorPoint(0.5, 0.5);
        this.node.setPosition(0, 0, 0);
    }

    setController(controller: any): void {
        this.controller = controller;
    }

    /**
     * 初始化卡牌关卡：清空棋盘节点下所有旧内容（含场景模板遗留的背景节点，
     * 避免旧图盖住新层级）-> 重建 池塘装饰/卡槽/卡牌 三层
     */
    initBoard(cards: CardModel[], cardScale: number = 1): void {
        this.decorLayer = null;
        this.slotLayer = null;
        this.cardLayer = null;
        this.cardNodes.clear();
        this.cardScale = Math.max(0.4, Math.min(1, cardScale));
        this.totalCards = cards.length;
        this.node.removeAllChildren();
        this.initDecorLayer();
        this.initSlotLayer();
        this.initCardLayer(cards);
    }

    // ==================== 场景装饰 ====================

    /** 池塘氛围装饰：天蓝底板 + 云朵 + 水波纹（棋盘本地原点 = 屏幕中心） */
    private initDecorLayer(): void {
        if (!this.decorLayer) {
            this.decorLayer = new Node('BgDecor');
            this.node.addChild(this.decorLayer);
        }
        this.decorLayer.setSiblingIndex(0);
        this.decorLayer.removeAllChildren();

        const visible = view.getVisibleSize();
        const tm = ThemeManager.getInstance();
        const palette = tm.palette;
        const decor = new Node('Decor');
        this.decorLayer.addChild(decor);
        decor.addComponent(UITransform).setContentSize(visible.width, visible.height);
        const g = decor.addComponent(Graphics);

        // 全屏天蓝水面
        g.fillColor = tm.hexToColor(palette.sky, 255);
        g.rect(-visible.width / 2, -visible.height / 2, visible.width, visible.height);
        g.fill();

        // 水波纹
        g.strokeColor = new Color(255, 255, 255, 90);
        g.lineWidth = 3;
        for (let i = 0; i < 5; i++) {
            const ry = -visible.height / 2 + 120 + i * 90;
            g.moveTo(-visible.width / 2 + 40, ry);
            g.bezierCurveTo(-100, ry + 18, 100, ry - 14, visible.width / 2 - 40, ry);
            g.stroke();
        }

        // 云朵（顶部两团）
        const drawCloud = (cx: number, cy: number, scale: number) => {
            g.fillColor = new Color(255, 255, 255, 200);
            g.circle(cx, cy, 26 * scale);
            g.fill();
            g.circle(cx + 30 * scale, cy + 8 * scale, 20 * scale);
            g.fill();
            g.circle(cx - 30 * scale, cy + 6 * scale, 18 * scale);
            g.fill();
        };
        drawCloud(-visible.width / 4, visible.height / 2 - 90, 1);
        drawCloud(visible.width / 4, visible.height / 2 - 60, 0.8);

        // 主题背景贴图（可选）：按 cover 模式等比缩放铺满全屏，居中显示
        tm.loadBackgroundFrame().then((frame) => {
            if (!frame || !this.decorLayer) return;
            const bgImg = new Node('ThemeBg');
            this.decorLayer.addChild(bgImg);
            const ow = frame.originalSize.width;
            const oh = frame.originalSize.height;
            const scale = Math.max(visible.width / ow, visible.height / oh);
            bgImg.addComponent(UITransform).setContentSize(ow * scale, oh * scale);
            const sprite = bgImg.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.spriteFrame = frame;
            bgImg.setPosition(0, 0, 0);
        });
    }

    /** 底部 7 格收集槽：奶油色圆角槽 + 顶部金色卡扣 + 序号，未满时有呼吸感的内描边 */
    private initSlotLayer(): void {
        if (!this.slotLayer) {
            this.slotLayer = new Node('SlotLayer');
            this.node.addChild(this.slotLayer);
        }
        this.slotLayer.setSiblingIndex(1);
        this.slotLayer.removeAllChildren();

        const visible = view.getVisibleSize();
        // 卡槽位置/间距与棋盘布局共用同一套计算，避免竖屏和宽屏下错位
        const layout = computeBoardLayout(visible.width, visible.height, this.totalCards);
        this.slotBaseY = layout.slotBaseY;
        this.slotGap = layout.slotGap;

        // 7 格统一宽度：按间距留出 8px 间隙；窄屏下允许缩到 38px，避免相邻卡槽重叠
        const slotW = Math.max(38, Math.min(SLOT_WIDTH, this.slotGap - 8));
        const slotH = Math.max(60, Math.min(SLOT_HEIGHT, slotW * 1.23));
        const radius = Math.min(14, slotW * 0.2);
        // 槽内卡牌需完整落在槽中：按槽高留出上下边距反推缩放
        const cardH = CARD_HEIGHT * this.cardScale;
        this.slotCardScale = Math.max(0.3, Math.min(0.66, (slotH - 14) / cardH));

        for (let i = 0; i < SLOT_COUNT; i++) {
            const slotNode = new Node(`Slot_${i}`);
            this.slotLayer.addChild(slotNode);
            slotNode.setPosition(this.getSlotPos(i));
            slotNode.addComponent(UITransform).setContentSize(slotW, slotH);
            const g = slotNode.addComponent(Graphics);

            // 柔和投影
            g.fillColor = new Color(120, 180, 165, 55);
            g.roundRect(-slotW / 2, -slotH / 2 - 3, slotW, slotH, radius);
            g.fill();
            // 奶油底
            g.fillColor = new Color(255, 252, 240, 190);
            g.roundRect(-slotW / 2, -slotH / 2, slotW, slotH, radius);
            g.fill();
            // 金色描边
            g.strokeColor = new Color(226, 200, 146, 170);
            g.lineWidth = 2;
            g.roundRect(-slotW / 2, -slotH / 2, slotW, slotH, radius);
            g.stroke();
            // 顶部金色卡扣（与卡牌风格呼应）
            g.fillColor = new Color(247, 205, 110, 160);
            g.roundRect(-slotW * 0.22, slotH / 2 - 7, slotW * 0.44, 9, 4);
            g.fill();

            // 槽内序号，提示这是第几个收集位
            const idxNode = new Node('Index');
            slotNode.addChild(idxNode);
            idxNode.setPosition(0, -slotH / 2 + 14, 0);
            const idxLabel = idxNode.addComponent(Label);
            idxLabel.string = `${i + 1}`;
            idxLabel.fontSize = 15;
            idxLabel.lineHeight = 15;
            idxLabel.color = new Color(196, 176, 136, 200);
            ThemeManager.getInstance().applyFont(idxLabel);
        }
    }

    // ==================== 卡牌节点 ====================

    private initCardLayer(cards: CardModel[]): void {
        if (!this.cardLayer) {
            this.cardLayer = new Node('CardLayer');
            this.node.addChild(this.cardLayer);
        }
        this.cardLayer.setSiblingIndex(2);
        this.cardLayer.removeAllChildren();
        this.cardNodes.clear();

        // 低层级先创建，高层级后创建（后创建的节点渲染在上）
        const sorted = [...cards].sort((a, b) => a.zIndex - b.zIndex);
        for (const card of sorted) {
            this.createCardView(card);
        }
        this.refreshBlockedVisuals(cards);
    }

    private createCardView(card: CardModel): Node {
        const node = new Node(`Card_${card.id}`);
        node.parent = this.cardLayer!;
        node.setPosition(card.posX, card.posY, 0);
        node.addComponent(UITransform).setContentSize(CARD_WIDTH, CARD_HEIGHT);
        node.setScale(this.cardScale, this.cardScale, 1);
        const script = node.addComponent(CardView);
        script.initWithCard(card);
        this.cardNodes.set(card.id, node);

        // 点击收集：被遮挡的卡牌在回调里直接忽略（置灰且不响应）
        node.on(Node.EventType.TOUCH_END, () => {
            if (this.paused) return;
            if (script.isBlocked()) {
                if (this.audioUtils) this.audioUtils.playClick();
                return;
            }
            if (!this.controller) return;
            this.controller.pickCard(card.id);
        }, this);

        return node;
    }

    /** 卡槽索引 -> 卡槽位置（棋盘本地坐标） */
    private getSlotPos(index: number): Vec3 {
        return v3((index - (SLOT_COUNT - 1) / 2) * this.slotGap, this.slotBaseY, 0);
    }

    // ==================== Model 事件驱动的动画 ====================

    /** 点击成功：卡牌飞向卡槽对应位置并缩小（适配卡槽尺寸） */
    handlePickSuccess(data: { card: CardModel, slotIndex: number }): void {
        const node = this.cardNodes.get(data.card.id);
        if (!node) return;
        if (this.audioUtils) this.audioUtils.playClick();

        const target = this.getSlotPos(data.slotIndex);
        const slotScale = this.cardScale * this.slotCardScale;
        // 飞行中置顶显示
        node.setSiblingIndex(node.parent!.children.length - 1);
        tween(node)
            .parallel(
                tween(node).to(0.22, { position: target }, { easing: 'sineInOut' }),
                tween(node).to(0.22, { scale: v3(slotScale, slotScale, 1) })
            )
            .call(() => {
                node.setPosition(target);
            })
            .start();
    }

    /** 撤销道具：卡槽最后一张卡飞回场上原位并恢复大小 */
    handleUndo(data: { card: CardModel }): void {
        const node = this.cardNodes.get(data.card.id);
        if (!node || !node.isValid) return;
        const target = v3(data.card.posX, data.card.posY, 0);
        tween(node)
            .parallel(
                tween(node).to(0.25, { position: target }, { easing: 'sineInOut' }),
                tween(node).to(0.25, { scale: v3(this.cardScale, this.cardScale, 1) })
            )
            .call(() => {
                node.setPosition(target);
            })
            .start();
    }

    /** 洗牌道具：场上卡牌 type 已重排，销毁并按 zIndex 顺序重建全部场上卡牌节点 */
    handleShuffle(data: { cardList: CardModel[] }): void {
        for (const card of data.cardList) {
            const node = this.cardNodes.get(card.id);
            if (node && node.isValid) {
                node.destroy();
            }
            this.cardNodes.delete(card.id);
        }
        const sorted = [...data.cardList].sort((a, b) => a.zIndex - b.zIndex);
        for (const card of sorted) {
            this.createCardView(card);
        }
        this.refreshBlockedVisuals(data.cardList);
    }

    /** 提示道具：目标卡牌放大脉冲两次提醒玩家点击 */
    handleHint(cardId: number): void {
        const node = this.cardNodes.get(cardId);
        if (!node || !node.isValid) return;
        const s = this.cardScale;
        tween(node)
            .to(0.15, { scale: v3(s * 1.15, s * 1.15, 1) })
            .to(0.15, { scale: v3(s, s, 1) })
            .to(0.15, { scale: v3(s * 1.15, s * 1.15, 1) })
            .to(0.15, { scale: v3(s, s, 1) })
            .start();
    }

    /** 凑三消除：3 张卡缩小消失，卡槽里后面的卡平滑向前补位 */
    handleEliminate(data: { type: number, cards: CardModel[] }): void {
        if (this.audioUtils) this.audioUtils.playMerge();

        this.scheduleOnce(() => {
            // 1. 消除的 3 张卡淡出
            for (const card of data.cards) {
                const node = this.cardNodes.get(card.id);
                if (!node || !node.isValid) continue;
                this.cardNodes.delete(card.id);
                const opacity = node.getComponent(UIOpacity) || node.addComponent(UIOpacity);
                const s = this.cardScale * 0.2;
                tween(node)
                    .parallel(
                        tween(node).to(0.18, { scale: v3(s, s, 1) }),
                        tween(opacity).to(0.18, { opacity: 0 })
                    )
                    .call(() => node.destroy())
                    .start();
            }

            // 2. 剩余卡槽卡牌按新索引平滑补位
            this.scheduleOnce(() => {
                const slotList = this.controller?.getSlotList?.() || [];
                slotList.forEach((card: CardModel, index: number) => {
                    const node = this.cardNodes.get(card.id);
                    if (!node || !node.isValid) return;
                    tween(node).to(0.15, { position: this.getSlotPos(index) }, { easing: 'sineOut' }).start();
                });
            }, 0.2);
        }, 0.25);
    }

    /** 遮挡状态刷新：卡牌飞出后，被压住的卡解除遮挡（变亮、可点击） */
    handleBoardRefresh(data: { cardList: CardModel[] }): void {
        this.refreshBlockedVisuals(data.cardList);
    }

    private refreshBlockedVisuals(cardList: CardModel[]): void {
        for (const card of cardList) {
            const node = this.cardNodes.get(card.id);
            if (!node || !node.isValid) continue;
            const script = node.getComponent(CardView);
            if (script) {
                script.setBlockedVisual(card.isBlocked);
            }
        }
    }
}
