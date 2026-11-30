import { EventTarget, Rect } from 'cc';
import CardModel from "./CardModel";
import { CARD_WIDTH, CARD_HEIGHT, CLUSTER_GAP_RATIO, CLUSTER_STEP_MAX_RATIO, CLUSTER_STEP_MIN_RATIO, ROW_CLUSTER_COUNT, computeBoardLayout, distributeClusterSizes } from "./ConstValue";

/** 卡牌玩法事件：Model 只 emit，View/Controller 监听后驱动动画与 UI */
export const CardGameEvents = {
    /** 点击成功：{ card, slotIndex } */
    PICK_SUCCESS: 'card:pick_success',
    /** 点击失败：{ cardId, reason } */
    PICK_FAIL: 'card:pick_fail',
    /** 凑齐三张消除：{ type, cards } */
    ELIMINATE: 'card:eliminate',
    /** 场上遮挡状态刷新：{ cardList } */
    BOARD_REFRESH: 'card:board_refresh',
    /** 通关：场上卡牌清空 */
    GAME_WIN: 'card:game_win',
    /** 失败：卡槽满 7 张且未触发消除 */
    GAME_FAIL: 'card:game_fail',
    /** 撤销：卡槽最后一张放回场上 { card } */
    UNDO: 'card:undo',
    /** 洗牌：场上卡牌 type 重新随机 { cardList } */
    SHUFFLE: 'card:shuffle',
};

/**
 * 卡牌玩法数据模型
 * - cardList: CardModel[]        场上卡牌（一维列表，无网格）
 * - slotList: CardModel[]        底部收集卡槽，最大 7 张
 * 核心规则：
 * 1. 只有 isBlocked === false 的卡牌可点击
 * 2. 点击后卡牌进入卡槽，3 张同 type 连续相邻时自动消除并补位
 * 3. 卡槽满 7 张且未消除 => 失败；场上清空 => 通关
 */
export class CardGameModel extends EventTarget {
    /**
     * 遮挡阈值：被上层卡覆盖超过该比例才算不可点。
     * 参考图里下层卡只露出一部分，因此阈值要明显低于「露出一半」，
     * 保证扇形错开后只有最上面一张可点。
     */
    private static readonly BLOCK_COVER_RATIO = 0.18;

    cardList: CardModel[] = [];
    slotList: CardModel[] = [];
    /** 卡槽最大容量 */
    maxSlot: number = 7;
    /** 关卡得分（每组消除 +10） */
    score: number = 0;

    private nextId: number = 1;
    private cardWidth: number = CARD_WIDTH;
    private cardHeight: number = CARD_HEIGHT;
    /** 本关卡牌缩放比例（由布局计算得出，View 直接复用，避免两处算法不一致） */
    cardScale: number = 1;

    /**
     * 生成关卡：N 组三元组（每组同 type），分层错位堆叠摆放，最后计算初始遮挡状态
     * @param layoutWidth  棋盘可用宽度（屏幕可见宽度），用于保证卡牌不超出屏幕左右边缘
     * @param layoutHeight 棋盘可用高度，用于按比例计算三行位置
     */
    init(levelId: number, layoutWidth: number = 640, layoutHeight: number = 1136): void {
        this.cardList = [];
        this.slotList = [];
        this.score = 0;
        this.nextId = 1;

        // 每关的三元组数量（第 1 关 7 组 = 21 张，与参考截图一致），类型数量随关卡递增
        const tripleCount = 6 + levelId;
        const typeCount = Math.min(3 + Math.floor((levelId - 1) / 2), 5);
        const total = tripleCount * 3;

        // 固定每行 3 簇（共 9 簇），卡牌在簇间平均分配，避免某行空出一大块
        const rowClusterCounts = [ROW_CLUSTER_COUNT, ROW_CLUSTER_COUNT, ROW_CLUSTER_COUNT];
        const clusterSizes = distributeClusterSizes(total);

        // 簇内扇形步长：每簇随机取值，让每叠露出的宽度有大有小（参考图效果）
        const stackStepRatios = clusterSizes.map(() =>
            CLUSTER_STEP_MIN_RATIO + Math.random() * (CLUSTER_STEP_MAX_RATIO - CLUSTER_STEP_MIN_RATIO));

        // 布局按每簇实际步长计算，避免随机大跨度把整行挤出屏幕
        const layout = computeBoardLayout(layoutWidth, layoutHeight, total, undefined, undefined, stackStepRatios);
        const scale = layout.cardScale;
        const cardW = CARD_WIDTH * scale;
        const cardH = CARD_HEIGHT * scale;
        this.cardWidth = cardW;
        this.cardHeight = cardH;
        this.cardScale = scale;

        // 为每组随机分配类型（保证场上所有 type 数量都是 3 的倍数，必可消除）
        const types: number[] = [];
        for (let t = 0; t < tripleCount; t++) {
            types.push(1 + Math.floor(Math.random() * typeCount));
        }

        // 三行簇堆叠布局（贴参考玩法）：行位置由「顶部信息栏下沿」到「卡槽上沿」之间的
        // 可用区域均分，簇内 2~3 张扇形错开堆叠
        const usableWidth = Math.max(320, layoutWidth);
        const rowY = layout.rowY;
        const maxCenterX = layout.maxCenterX;

        const stackSteps = stackStepRatios.map(ratio => cardW * ratio);
        // 每叠随机决定向左还是向右展开，避免所有叠看起来一模一样
        const stackDirs = clusterSizes.map(() => (Math.random() < 0.5 ? -1 : 1));
        const clusterGap = cardW * CLUSTER_GAP_RATIO;
        // 每簇的横向占用宽度 = 一张卡宽 + 扇形展开的额外宽度
        const clusterSpans = clusterSizes.map((size, i) => cardW + (size - 1) * stackSteps[i]);

        let placed = 0;
        let clusterIdx = 0;
        for (let r = 0; r < rowClusterCounts.length; r++) {
            const n = rowClusterCounts[r];
            const rowSpans = clusterSpans.slice(clusterIdx, clusterIdx + n);
            const rowSpan = rowSpans.reduce((a, b) => a + b, 0) + (n - 1) * clusterGap;
            // 整行居中，并在剩余边距内轻微随机偏移（不会把卡推出屏幕）
            const margin = Math.max(0, (usableWidth - rowSpan) / 2 - 4);
            const rowShift = (Math.random() - 0.5) * Math.min(24, margin);
            // 从左到右依次排布，簇与簇之间留出间隙，避免相邻簇互相压住
            let cursor = -rowSpan / 2;
            for (let j = 0; j < n; j++) {
                const size = clusterSizes[clusterIdx] || 2;
                const span = clusterSpans[clusterIdx];
                const stackStep = stackSteps[clusterIdx];
                const stackDir = stackDirs[clusterIdx];
                const cx = Math.round(cursor + span / 2 + rowShift);
                const cy = Math.round(rowY[r] + (Math.random() - 0.5) * cardH * 0.17);
                // 簇内堆叠：后层卡只露出一条边（宽度随簇变化），zIndex 递增，上层压住下层
                for (let k = 0; k < size; k++) {
                    const type = types[Math.floor(placed / 3)];
                    // 以簇中心对称扇形展开（方向随机），每层露出 stackStep 宽的一条边
                    const stackOffset = (k - (size - 1) / 2) * stackStep * stackDir;
                    const stackTilt = (k - (size - 1) / 2) * cardH * 0.018;
                    const jitterX = stackOffset + (Math.random() - 0.5) * cardW * 0.04;
                    const x = Math.round(Math.max(-maxCenterX, Math.min(maxCenterX, cx + jitterX)));
                    const y = Math.round(cy + stackTilt + (Math.random() - 0.5) * cardH * 0.03);
                    this.cardList.push(new CardModel(this.nextId++, type, x, y, clusterIdx * 10 + k));
                    placed++;
                }
                cursor += span + clusterGap;
                clusterIdx++;
            }
        }

        this.updateBlockedState();
    }

    getCardList(): CardModel[] {
        return this.cardList;
    }

    getSlotList(): CardModel[] {
        return this.slotList;
    }

    getCardById(id: number): CardModel | undefined {
        return this.cardList.find(c => c.id === id) || this.slotList.find(c => c.id === id);
    }

    /**
     * 核心遮挡判定：遍历所有卡牌，若被任意 zIndex 更高的卡牌覆盖超过阈值面积，
     * 则 isBlocked = true（不可点击、置灰显示）
     */
    updateBlockedState(): void {
        for (const card of this.cardList) {
            card.isBlocked = false;
            const rect = this.getCardRect(card);
            for (const other of this.cardList) {
                if (other === card || other.zIndex <= card.zIndex) {
                    continue;
                }
                const otherRect = this.getCardRect(other);
                if (!rect.intersects(otherRect)) {
                    continue;
                }
                // 计算相交面积占比
                const ix = Math.min(rect.xMax, otherRect.xMax) - Math.max(rect.x, otherRect.x);
                const iy = Math.min(rect.yMax, otherRect.yMax) - Math.max(rect.y, otherRect.y);
                if (ix <= 0 || iy <= 0) {
                    continue;
                }
                const coverRatio = (ix * iy) / (this.cardWidth * this.cardHeight);
                if (coverRatio > CardGameModel.BLOCK_COVER_RATIO) {
                    card.isBlocked = true;
                    break;
                }
            }
        }
    }

    private getCardRect(card: CardModel): Rect {
        return new Rect(
            card.posX - this.cardWidth / 2,
            card.posY - this.cardHeight / 2,
            this.cardWidth,
            this.cardHeight
        );
    }

    /**
     * 点击卡牌入口（View 点击回调 -> Controller.pickCard -> 这里）
     * 流程：校验 -> 移出场上并入卡槽 -> 凑三消除 -> 遮挡刷新 -> 胜负判定
     */
    pickCard(cardId: number): boolean {
        const card = this.cardList.find(c => c.id === cardId);
        if (!card) {
            this.emit(CardGameEvents.PICK_FAIL, { cardId, reason: 'not_found' });
            return false;
        }
        if (card.isBlocked) {
            // 被遮挡的卡牌不可点击
            this.emit(CardGameEvents.PICK_FAIL, { cardId, reason: 'blocked' });
            return false;
        }
        if (this.slotList.length >= this.maxSlot) {
            this.emit(CardGameEvents.GAME_FAIL, {});
            return false;
        }

        // 1. 移出场上，加入卡槽
        this.cardList = this.cardList.filter(c => c.id !== cardId);
        this.slotList.push(card);
        const insertIndex = this.slotList.length - 1;
        this.emit(CardGameEvents.PICK_SUCCESS, { card, slotIndex: insertIndex });

        // 2. 凑三消除：卡槽中 3 张同 type 连续相邻时才消除（新卡只会让尾部/相邻段成三连，全表扫描一次即可）
        const removed: CardModel[] = [];
        for (let i = 0; i + 2 < this.slotList.length; i++) {
            const a = this.slotList[i];
            const b = this.slotList[i + 1];
            const c = this.slotList[i + 2];
            if (a.type === b.type && b.type === c.type) {
                removed.push(a, b, c);
                break;
            }
        }
        if (removed.length > 0) {
            this.slotList = this.slotList.filter(c => removed.indexOf(c) < 0);
            this.score += 10;
            this.emit(CardGameEvents.ELIMINATE, { type: removed[0].type, cards: removed });
        }

        // 3. 刷新全场遮挡状态（卡牌飞出后原本被压住的卡可能解除遮挡）
        this.updateBlockedState();
        this.emit(CardGameEvents.BOARD_REFRESH, { cardList: this.cardList });

        // 4. 胜负判定：场上清空 = 通关；卡槽满 7 且未消除 = 失败
        if (this.cardList.length === 0) {
            this.emit(CardGameEvents.GAME_WIN, { score: this.score });
            return true;
        }
        if (this.slotList.length >= this.maxSlot) {
            this.emit(CardGameEvents.GAME_FAIL, { score: this.score });
            return true;
        }
        return true;
    }

    /**
     * 撤销道具：把卡槽最后一张放回场上原位（posX/posY 未变，可直接回位）
     * 返回是否撤销成功（卡槽为空时失败）
     */
    undo(): boolean {
        if (this.slotList.length === 0) {
            return false;
        }
        const card = this.slotList.pop()!;
        this.cardList.push(card);
        this.updateBlockedState();
        this.emit(CardGameEvents.UNDO, { card });
        this.emit(CardGameEvents.BOARD_REFRESH, { cardList: this.cardList });
        return true;
    }

    /**
     * 洗牌道具：场上卡牌的 type 重新随机洗匀（位置/zIndex 不变），槽内不动
     * 返回是否洗牌成功（场上无卡时失败）
     */
    shuffleBoard(): boolean {
        if (this.cardList.length === 0) {
            return false;
        }
        const types = this.cardList.map(c => c.type);
        // Fisher-Yates 洗匀后按原顺序回填（保证各 type 数量不变，必可消除）
        for (let i = types.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = types[i];
            types[i] = types[j];
            types[j] = tmp;
        }
        this.cardList.forEach((c, i) => { c.type = types[i]; });
        this.updateBlockedState();
        this.emit(CardGameEvents.SHUFFLE, { cardList: this.cardList });
        this.emit(CardGameEvents.BOARD_REFRESH, { cardList: this.cardList });
        return true;
    }

    /**
     * 提示道具：优先返回一张"可点击且与卡槽内同 type"的卡 id；
     * 没有匹配时返回任意一张未遮挡卡 id；全场无可点卡牌时返回 null
     */
    getHintCardId(): number | null {
        const candidates = this.cardList.filter(c => !c.isBlocked);
        if (candidates.length === 0) {
            return null;
        }
        const slotTypes = new Set(this.slotList.map(c => c.type));
        const matched = candidates.find(c => slotTypes.has(c.type));
        return (matched || candidates[0]).id;
    }
}
