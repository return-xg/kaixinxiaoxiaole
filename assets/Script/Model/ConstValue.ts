/** 卡牌玩法尺寸常量（棋盘本地坐标系，单位：像素） */
export const CARD_WIDTH = 110;
/** 卡牌比例贴近参考图（约 0.68 宽高比），让插画在卡面中占比更大 */
export const CARD_HEIGHT = 162;

/** 底部卡槽 */
export const SLOT_COUNT = 7;
export const SLOT_GAP = 88;
export const SLOT_WIDTH = 78;
export const SLOT_HEIGHT = 96;

/** 棋盘布局结果：卡牌缩放、三行行心 Y、卡牌中心允许的最大横向偏移 */
export interface BoardLayout {
    cardScale: number;
    rowY: number[];
    maxCenterX: number;
    /** 卡槽中心 Y */
    slotBaseY: number;
    /** 卡槽间距 */
    slotGap: number;
}

/** 顶部信息栏预留高度：TopInfo 距顶 104 + 内容高 180 */
export const TOP_INFO_HEIGHT = 284;
/** 底部预留高度：卡槽中心 -h/2+205、卡槽高 96 => 上沿 -h/2+253，再留 8px 间距 */
export const BOTTOM_BAR_HEIGHT = 261;

/** 每行簇数（三行共 9 簇） */
export const ROW_CLUSTER_COUNT = 3;
/** 棋盘总簇数 */
export const CLUSTER_TOTAL = ROW_CLUSTER_COUNT * 3;
/**
 * 簇内扇形错开步长范围（相对卡宽）：每叠随机取值，让露出宽度有大有小。
 * 参考图里后层只露出一条边，同时不同叠的露出宽度差别明显。
 */
export const CLUSTER_STEP_MIN_RATIO = 0.30;
export const CLUSTER_STEP_MAX_RATIO = 0.62;
/** 未传入实际步长时的兜底平均步长 */
export const CLUSTER_STEP_AVG_RATIO = 0.46;
/** 簇与簇之间的水平间隙（相对卡宽） */
export const CLUSTER_GAP_RATIO = 0.1;

/** 把场上卡牌平均分到 9 个簇里（余数补给前几簇，最多相差 1 张） */
export function distributeClusterSizes(totalCards: number): number[] {
    const base = Math.floor(totalCards / CLUSTER_TOTAL);
    const remainder = totalCards % CLUSTER_TOTAL;
    const sizes: number[] = [];
    for (let i = 0; i < CLUSTER_TOTAL; i++) {
        sizes.push(base + (i < remainder ? 1 : 0));
    }
    return sizes;
}

/**
 * 按实际可见区域计算棋盘布局：
 * - 顶部预留信息栏高度、底部预留道具栏高度（调用方可传入实测边界）
 * - 剩余高度不足时整体缩小卡牌，避免三行互相挤压
 * - 横向按屏幕宽度收缩，保证两侧卡牌完整可见
 */
export function computeBoardLayout(
    width: number,
    height: number,
    totalCards: number = 21,
    topBound?: number,
    bottomBound?: number,
    clusterStepRatios?: number[]
): BoardLayout {
    const w = Math.max(320, width);
    const h = Math.max(560, height);
    // 顶部/底部各留 6px 安全间距，避免簇内随机错位后贴边
    const top = (topBound !== undefined ? topBound : h / 2 - TOP_INFO_HEIGHT) - 6;
    const bottom = (bottomBound !== undefined ? bottomBound : -h / 2 + BOTTOM_BAR_HEIGHT) + 6;
    const band = Math.max(CARD_HEIGHT * 0.5, top - bottom);

    // 三行共需 3 张卡高 + 2 个行距 + 簇内上下错位余量
    const heightScale = band / (CARD_HEIGHT * 3.75);
    // 横向约束：按本关实际每行卡牌数量计算，避免用最坏情况把卡牌整体缩得过小
    const clusterSizes = distributeClusterSizes(totalCards);
    let maxRowUnits = 0;
    for (let r = 0; r < 3; r++) {
        let units = (ROW_CLUSTER_COUNT - 1) * CLUSTER_GAP_RATIO;
        for (let j = 0; j < ROW_CLUSTER_COUNT; j++) {
            const clusterIndex = r * ROW_CLUSTER_COUNT + j;
            const size = clusterSizes[clusterIndex] || 1;
            const stepRatio = clusterStepRatios && clusterStepRatios[clusterIndex] !== undefined
                ? clusterStepRatios[clusterIndex]
                : CLUSTER_STEP_AVG_RATIO;
            units += 1 + (size - 1) * stepRatio;
        }
        maxRowUnits = Math.max(maxRowUnits, units);
    }
    const widthScale = (w - 24) / (CARD_WIDTH * maxRowUnits);
    const cardScale = Math.max(0.38, Math.min(1, heightScale, widthScale));
    const cardH = CARD_HEIGHT * cardScale;
    const cardW = CARD_WIDTH * cardScale;
    // 行距优先保持紧凑（1.28 卡高），并预留簇内随机错位空间
    const jitterY = cardH * 0.085;
    const rowGap = Math.max(0, Math.min(cardH * 1.28, (band - cardH) / 2 - jitterY));
    const midY = (top + bottom) / 2;
    const rowY = [midY + rowGap, midY, midY - rowGap];

    // 卡牌中心的最大横向偏移：整行已按实际宽度排布，这里只做兜底夹紧
    const maxCenterX = Math.max(cardW / 2, w / 2 - cardW / 2 - 4);

    return {
        cardScale,
        rowY,
        maxCenterX,
        slotBaseY: -h / 2 + 205,
        slotGap: Math.min(SLOT_GAP, (w - 24) / SLOT_COUNT),
    };
}
