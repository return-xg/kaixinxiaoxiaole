import { _decorator, Component, Node, Graphics, Color, UITransform, Label, Sprite, UIOpacity } from 'cc';
const { ccclass } = _decorator;

import CardModel, { getCardTypeName } from '../Model/CardModel';
import { CARD_WIDTH, CARD_HEIGHT } from '../Model/ConstValue';
import { ThemeManager } from '../Utils/ThemeManager';

/**
 * 单张卡牌视图组件（《抓鸭啦》玩法）
 * 外观：奶油底 + 金色描边 + 顶部金色卡扣 + 类型贴图 + 底部名称文字
 * 被遮挡时整卡半透明置灰（isBlocked），由 CardBoardView 统一刷新
 */
@ccclass('CardView')
export class CardView extends Component {
    private card: CardModel | null = null;
    private opacity: UIOpacity | null = null;
    /** 被遮挡时覆盖在卡面上的灰白蒙层（保留轮廓，可看到后面的卡） */
    private veil: Node | null = null;

    /** 创建卡牌外观并记录数据 */
    initWithCard(card: CardModel): void {
        this.card = card;
        const w = CARD_WIDTH;
        const h = CARD_HEIGHT;

        // 卡牌底图：投影层 + 奶油底 + 金色描边
        const g = this.node.addComponent(Graphics);
        g.fillColor = new Color(170, 150, 110, 110);
        g.roundRect(-w / 2, -h / 2 - 6, w, h + 6, 14);
        g.fill();
        g.fillColor = new Color(255, 248, 224, 255);
        g.roundRect(-w / 2, -h / 2, w, h, 14);
        g.fill();
        g.strokeColor = new Color(212, 175, 110, 255);
        g.lineWidth = 3;
        g.roundRect(-w / 2, -h / 2, w, h, 14);
        g.stroke();

        // 顶部金色卡扣（参考图：卡顶横贯约 55% 宽度的黄色圆角装饰条）
        g.fillColor = new Color(247, 205, 110, 255);
        g.roundRect(-30, h / 2 - 11, 60, 15, 7);
        g.fill();

        // 底部名称条：参考图里名称只占卡底一条窄带，其余高度全部留给插画
        const nameBandH = 20;
        g.fillColor = new Color(250, 240, 214, 255);
        g.roundRect(-w / 2 + 2, -h / 2 + 2, w - 4, nameBandH, 6);
        g.fill();
        // 名称条上沿的金色细分隔线
        g.strokeColor = new Color(226, 195, 132, 220);
        g.lineWidth = 2;
        g.moveTo(-w / 2 + 5, -h / 2 + nameBandH + 2);
        g.lineTo(w / 2 - 5, -h / 2 + nameBandH + 2);
        g.stroke();

        // 类型贴图（主题 pieces/level_{type}，加载失败用圆形兜底）
        // 素材为满幅插画（700x812）。插画铺满名称条以上的整块卡面，只留一圈窄奶油边，
        // 与参考图一致：插画占比大、四周留细边、名称压在最底部
        const imgPad = 4;
        const imgW = w - imgPad * 2;
        const imgH = h - nameBandH - imgPad * 2;
        const imgNode = new Node('CardImage');
        this.node.addChild(imgNode);
        imgNode.setPosition(0, -h / 2 + nameBandH + imgPad + imgH / 2, 0);
        const imgTransform = imgNode.addComponent(UITransform);
        imgTransform.setContentSize(imgW, imgH);
        const sprite = imgNode.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        ThemeManager.getInstance().loadPieceFrame(card.type).then((frame) => {
            if (!imgNode.isValid) return;
            if (frame) {
                sprite.spriteFrame = frame;
                // 赋帧后再锁定一次尺寸，避免渲染组件把节点尺寸改回贴图原始大小
                sprite.sizeMode = Sprite.SizeMode.CUSTOM;
                imgTransform.setContentSize(imgW, imgH);
            } else {
                // 同一节点只能有一个渲染组件：先移除 Sprite 再画兜底圆盘
                imgNode.removeComponent(sprite);
                const fg = imgNode.addComponent(Graphics);
                fg.fillColor = new Color(255, 224, 140, 255);
                fg.circle(0, 0, Math.min(imgW, imgH) / 2 - 6);
                fg.fill();
                fg.strokeColor = new Color(212, 175, 110, 255);
                fg.lineWidth = 3;
                fg.circle(0, 0, Math.min(imgW, imgH) / 2 - 6);
                fg.stroke();
            }
        });
        // 插画外圈金色细框，强化参考图那种「卡内嵌画」的层次
        const frameNode = new Node('CardImageFrame');
        this.node.addChild(frameNode);
        frameNode.setPosition(0, -h / 2 + nameBandH + imgPad + imgH / 2, 0);
        frameNode.addComponent(UITransform).setContentSize(imgW, imgH);
        const frameG = frameNode.addComponent(Graphics);
        frameG.strokeColor = new Color(232, 202, 142, 235);
        frameG.lineWidth = 2;
        frameG.roundRect(-imgW / 2, -imgH / 2, imgW, imgH, 10);
        frameG.stroke();

        // 名称文字
        const nameNode = new Node('CardName');
        this.node.addChild(nameNode);
        nameNode.setPosition(0, -h / 2 + 4 + nameBandH / 2, 0);
        const label = nameNode.addComponent(Label);
        label.string = getCardTypeName(card.type);
        label.fontSize = 19;
        label.lineHeight = 20;
        label.color = new Color(122, 100, 62, 255);
        ThemeManager.getInstance().applyFont(label);

        // 遮挡蒙层：叠在卡面之上，被遮挡时显示成灰白半透明，仍能看清下方卡牌轮廓
        this.veil = new Node('BlockedVeil');
        this.node.addChild(this.veil);
        const veilG = this.veil.addComponent(Graphics);
        // 灰绿蒙层：后层卡整体压灰但仍能看清插画轮廓（参考图效果）
        veilG.fillColor = new Color(152, 168, 163, 120);
        veilG.roundRect(-w / 2, -h / 2, w, h, 14);
        veilG.fill();
        veilG.strokeColor = new Color(150, 166, 161, 160);
        veilG.lineWidth = 2;
        veilG.roundRect(-w / 2, -h / 2, w, h, 14);
        veilG.stroke();
        this.veil.active = card.isBlocked;

        // 整卡透明度控制（被遮挡时略微降低，突出可点击卡）
        this.opacity = this.node.getComponent(UIOpacity) || this.node.addComponent(UIOpacity);
        this.opacity.opacity = 255;
    }

    getCardId(): number {
        return this.card ? this.card.id : -1;
    }

    isBlocked(): boolean {
        return this.card ? this.card.isBlocked : true;
    }

    /** 遮挡状态刷新：置灰半透明 / 恢复正常 */
    setBlockedVisual(blocked: boolean): void {
        if (this.veil && this.veil.isValid) {
            this.veil.active = blocked;
        }
        if (this.opacity) {
            this.opacity.opacity = 255;
        }
    }
}
