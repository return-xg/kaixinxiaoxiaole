import { EventTarget, Rect } from 'cc';
import CardModel from "./CardModel";
import { CARD_WIDTH, CARD_HEIGHT } from "./ConstValue";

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
    cardList: CardModel[] = [];
    slotList: CardModel[] = [];
    /** 卡槽最大容量 */
    maxSlot: number = 7;
    /** 关卡得分（每组消除 +10） */
    score: number = 0;

    private nextId: number = 1;
    private cardWidth: number = CARD_WIDTH;
    private cardHeight: number = CARD_HEIGHT;

    /**
     * 生成关卡：N 组三元组（每组同 type），分层错位堆叠摆放，最后计算初始遮挡状态
     */
    init(levelId: number): void {
        this.cardList = [];
        this.slotList = [];
        this.score = 0;
        this.nextId = 1;

        // 每关的三元组数量（第 1 关 7 组 = 21 张，与参考截图一致），类型数量随关卡递增
        const tripleCount = 6 + levelId;
        const typeCount = Math.min(3 + Math.floor((levelId - 1) / 2), 5);

        // 为每组随机分配类型（保证场上所有 type 数量都是 3 的倍数，必可消除）
        const types: number[] = [];
        for (let t = 0; t < tripleCount; t++) {
            types.push(1 + Math.floor(Math.random() * typeCount));
        }

        // 三行簇堆叠布局（贴参考玩法）：行位置对齐参考图比例（首行在顶部文字下方，
        // 末行不压道具栏），每行 2~4 个簇，簇内 1~3 张小幅错位堆叠
        const total = tripleCount * 3;
        const rowY = [210, 10, -200];
        const rowClusterCounts = [4, 2, 3];
        // 簇大小：先全部按 2 张，再随机给 3 个簇 +1（共 9 簇 21 张）
        const clusterSizes: number[] = [];
        for (let i = 0; i < rowClusterCounts.reduce((a, b) => a + b, 0); i++) {
            clusterSizes.push(2);
        }
        for (let i = 0; i < total - clusterSizes.length * 2; i++) {
            clusterSizes[Math.floor(Math.random() * clusterSizes.length)]++;
        }

        const centers: Array<{ x: number; y: number }> = [];
        let placed = 0;
        let clusterIdx = 0;
        for (let r = 0; r < rowClusterCounts.length; r++) {
            const n = rowClusterCounts[r];
            const spread = 470;                     // 行内簇中心分布宽度
            const rowShift = (Math.random() - 0.5) * 90;
            for (let j = 0; j < n; j++) {
                const baseX = n === 1 ? 0 : -spread / 2 + (spread / (n - 1)) * j;
                const cx = Math.round(baseX + rowShift + (Math.random() - 0.5) * 36);
                const cy = Math.round(rowY[r] + (Math.random() - 0.5) * 26);
                centers.push({ x: cx, y: cy });
                const size = clusterSizes[clusterIdx] || 2;
                // 簇内堆叠：小幅错位、zIndex 递增（上层压住下层）
                for (let k = 0; k < size; k++) {
                    const type = types[Math.floor(placed / 3)];
                    const x = Math.round(cx + (Math.random() - 0.5) * 45);
                    const y = Math.round(cy + (Math.random() - 0.5) * 26);
                    this.cardList.push(new CardModel(this.nextId++, type, x, y, clusterIdx * 10 + k));
                    placed++;
                }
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
     * 核心遮挡判定：遍历所有卡牌，若被任意 zIndex 更高的卡牌覆盖超过 30% 面积，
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
                if (coverRatio > 0.3) {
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
