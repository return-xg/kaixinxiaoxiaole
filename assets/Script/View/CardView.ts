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

        // 顶部金色标题条（参考图：卡顶横贯约 70% 宽度的黄色圆角装饰条）
        g.fillColor = new Color(247, 205, 110, 255);
        g.roundRect(-40, h / 2 - 14, 80, 18, 8);
        g.fill();

        // 类型贴图（主题 pieces/level_{type}，加载失败用圆形兜底）
        const imgNode = new Node('CardImage');
        this.node.addChild(imgNode);
        imgNode.setPosition(0, 12, 0);
        imgNode.addComponent(UITransform).setContentSize(84, 84);
        const sprite = imgNode.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        ThemeManager.getInstance().loadPieceFrame(card.type).then((frame) => {
            if (!imgNode.isValid) return;
            if (frame) {
                sprite.spriteFrame = frame;
            } else {
                // 同一节点只能有一个渲染组件：先移除 Sprite 再画兜底圆盘
                imgNode.removeComponent(sprite);
                const fg = imgNode.addComponent(Graphics);
                fg.fillColor = new Color(255, 224, 140, 255);
                fg.circle(0, 0, 36);
                fg.fill();
                fg.strokeColor = new Color(212, 175, 110, 255);
                fg.lineWidth = 3;
                fg.circle(0, 0, 36);
                fg.stroke();
            }
        });

        // 名称文字
        const nameNode = new Node('CardName');
        this.node.addChild(nameNode);
        nameNode.setPosition(0, -52, 0);
        const label = nameNode.addComponent(Label);
        label.string = getCardTypeName(card.type);
        label.fontSize = 20;
        label.color = new Color(122, 100, 62, 255);
        ThemeManager.getInstance().applyFont(label);

        // 整卡透明度控制（置灰 = 半透明）
        this.opacity = this.node.getComponent(UIOpacity) || this.node.addComponent(UIOpacity);
        this.opacity.opacity = card.isBlocked ? 130 : 255;
    }

    getCardId(): number {
        return this.card ? this.card.id : -1;
    }

    isBlocked(): boolean {
        return this.card ? this.card.isBlocked : true;
    }

    /** 遮挡状态刷新：置灰半透明 / 恢复正常 */
    setBlockedVisual(blocked: boolean): void {
        if (this.opacity) {
            this.opacity.opacity = blocked ? 130 : 255;
        }
    }
}
