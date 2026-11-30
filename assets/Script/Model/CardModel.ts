/**
 * 卡牌数据模型（《抓鸭啦》玩法：卡牌堆叠 + 点击收集 + 凑三消除）
 * 场上所有卡牌用一维列表 CardModel[] 表示，不再有网格与等级概念。
 */
export default class CardModel {
    /** 唯一标识 */
    id: number;
    /** 卡牌类型（1..MAX_CARD_TYPE，无等级含义），对应主题贴图 pieces/level_{type} */
    type: number;
    /** 卡牌中心在棋盘本地坐标系的像素坐标 */
    posX: number;
    posY: number;
    /** 层级，越大越靠上；上层卡牌遮挡下层 */
    zIndex: number;
    /** 是否被上层卡牌遮挡（遮挡面积 > 30% 即不可点击） */
    isBlocked: boolean;

    constructor(id: number, type: number, posX: number, posY: number, zIndex: number) {
        this.id = id;
        this.type = type;
        this.posX = posX;
        this.posY = posY;
        this.zIndex = zIndex;
        this.isBlocked = false;
    }
}

/** 卡牌类型对应的名称与贴图（types 1..5） */
export const MAX_CARD_TYPE = 5;
export const CARD_TYPE_NAMES: string[] = ['鸭蛋', '小黄鸭', '游泳鸭', '戴帽鸭', '鸭王'];

export function getCardTypeName(type: number): string {
    return CARD_TYPE_NAMES[type - 1] || `类型${type}`;
}
