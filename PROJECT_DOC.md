# 抓鸭啦（kaixinxiaoxiaole）项目文档

基于 Cocos Creator 3.8.6 + TypeScript 的**卡牌堆叠收集**休闲游戏（玩法类似《羊了个羊》/《抓鸭啦》）。已彻底废弃早期的三消玩法与拖拽合成玩法，当前代码中不存在任何三消/合成逻辑。

---

## 1. 游戏概述

- **核心玩法**：三行簇堆叠的卡牌，点击未被遮挡的卡牌飞入底部卡槽；卡槽中 **3 张同类型且连续相邻**（i, i+1, i+2）的卡牌自动消除；场上卡牌清空即胜利，卡槽满 7 张且未触发消除即失败。
- **卡牌类型**（`type` 1~5，`MAX_CARD_TYPE = 5`，无等级含义）：

| type | 名称 | 主题贴图 |
|---|---|---|
| 1 | 鸭蛋 | `pieces/level_1.jpg` |
| 2 | 小黄鸭 | `pieces/level_2.jpg` |
| 3 | 游泳鸭 | `pieces/level_3.jpg` |
| 4 | 戴帽鸭 | `pieces/level_4.jpg` |
| 5 | 鸭王 | `pieces/level_5.jpg` |

- **道具**（底部道具栏，每项默认 1 次）：
  - **提示**：高亮一张可点击的卡（优先与卡槽内同 type）
  - **洗牌**：场上卡牌 type 重新随机洗匀（各 type 数量不变，保证必可消除）
  - **撤销**：卡槽最后一张卡放回场上原位
  - **延时**：倒计时 +30 秒
- **倒计时**：每关 180 秒，归零判负。
- **UI 布局**（对齐参考图《抓鸭啦》）：
  - 左上「每日签礼」金色胶囊按钮；右上暂停按钮 + 头像圆钮
  - 顶部纯文字信息（无面板）：第 X 关 / 关卡名 / 得分（带增长动画）/ 剩余 X 张 + 倒计时 / 斜体副标题
  - 三行簇堆叠卡牌区（行 y = +210 / +10 / -200，不遮挡顶部文字与底部区域）
  - 底部 7 格浅色卡槽（无底板）、道具栏（提示/洗牌/撤销/延时）、白色胶囊「回到第 X 关」
  - 结算面板：胜利显示「返回关卡 + 下一关」，失败显示「返回关卡 + 重新开始」
- **视觉风格**：治愈系 Q 版小清新 —— 浅薄荷绿 / 天蓝 / 奶油黄柔和色系，池塘 + 云朵氛围。

---

## 2. 架构设计

严格三层解耦：**Model 只管数据与规则并 emit 事件，View 只管表现，Controller 做桥接**。Model 不接触任何 UI 节点。

```
┌────────────┐  TOUCH_END  ┌──────────────┐  pickCard / undo /  ┌───────────────┐
│  GridView  │ ──────────> │ GameController│ ── shuffleBoard ──> │ CardGameModel │
│ (卡牌/动画) │ <─────────  │  (桥接/UI/道具)│ <─────────────────  │ (规则/卡牌数据) │
└────────────┘  事件驱动动画  └──────────────┘   emit 玩法事件      └───────────────┘
                                                      │
                                                ┌────────────┐
                                                │ ThemeManager│ 主题/换皮资源加载
                                                │ LevelConfig │ 关卡 JSON 配置
                                                └────────────┘
```

### 收集消除时序（一次完整交互）

```
TOUCH_END（未遮挡卡）→ GridView 回调 → Controller.pickCard(cardId)
                 → CardGameModel.pickCard
                     ├─ 被遮挡/不存在 → emit PICK_FAIL（View 忽略）
                     └─ 校验通过 → 卡移出场上、push 进 slotList
                            ├─ emit PICK_SUCCESS {card, slotIndex}
                            │        → View：卡牌 Tween 飞向卡槽并缩小至 0.66
                            ├─ 卡槽内 3 张同 type 连续相邻 → 移除并 +10 分
                            │        → emit ELIMINATE {type, cards}
                            │        → View：3 张卡缩小淡出，剩余卡槽卡平滑补位
                            ├─ emit BOARD_REFRESH {cardList}
                            │        → View：刷新遮挡置灰状态
                            └─ 胜负判定：场上空 → GAME_WIN；槽满未消 → GAME_FAIL
                                     → Controller：0.6s 后弹结算面板
```

---

## 3. 目录结构

```
assets/
├── Script/
│   ├── Model/                      # 数据与规则层
│   │   ├── CardModel.ts            # 卡牌数据：id/type/posX/posY/zIndex/isBlocked（一维列表，无网格）
│   │   ├── CardGameModel.ts        # 核心玩法模型（extends EventTarget）：initBoard 布局、
│   │   │                           #   updateBlockedState、pickCard、undo、shuffleBoard、getHintCardId
│   │   ├── ConstValue.ts           # CARD_WIDTH=110 / CARD_HEIGHT=150 / SLOT_COUNT=7 等常量
│   │   └── Level/
│   │       ├── LevelConfig.ts      # 关卡 JSON 结构定义 + LevelConfigService 加载器
│   │       ├── LevelFormula.ts     # 关卡数值公式
│   │       ├── LevelProgress.ts    # 关卡星级进度存档（localStorage）
│   │       ├── LevelSession.ts     # 选关 id 传递（Game 场景 onLoad 读取）
│   │       └── LevelState.ts       # 关卡状态
│   ├── View/
│   │   ├── GridView.ts             # 棋盘视图：三层（装饰/卡槽/卡牌）运行时重建、点击回调、Tween 动画
│   │   └── CardView.ts             # 单卡视图：Graphics 金边奶油卡底 + 主题贴图 + 名称 Label
│   ├── Controller/
│   │   ├── GameController.ts       # 主控制器：初始化、pickCard 转发、事件转发、顶部文字/道具栏/
│   │   │                           #   底部胶囊/每日签礼/头像/暂停面板/结算面板/倒计时
│   │   ├── LoginController.ts      # 登录页（编辑器预览端口 7456 自动注入 eruda 调试工具）
│   │   └── LevelSelectController.ts# 关卡选择
│   └── Utils/
│       ├── ThemeManager.ts         # 主题管理器（换皮系统核心，单例）
│       ├── AudioUtils.ts           # 音效（playClick / playMerge）
│       ├── ResourceLoader.ts       # 资源加载工具
│       └── Toast.ts                # 轻提示
├── resources/
│   ├── Themes/Duck/                # Duck 主题资源（换皮目录，见第 5 节）
│   │   ├── background.jpg          # 池塘背景图（cover 模式铺满全屏）
│   │   └── pieces/level_1~5.jpg    # 卡牌类型贴图
│   └── levels.json                 # 关卡配置（15 关）
└── Scene/
    ├── Login.scene                 # 登录/加载入口
    ├── Level.scene                 # 选关场景
    └── Game.scene                  # 游戏主场景（GameScene 下 Grid 三层均为运行时动态创建）
```

---

## 4. 核心模块说明

### 4.1 CardGameModel.ts（extends EventTarget，规则中心）

| API | 说明 |
|---|---|
| `init(levelId)` | 生成关卡：`tripleCount = 6 + levelId` 组三元组（第 1 关 7 组 = 21 张），`typeCount = min(3 + floor((levelId-1)/2), 5)` 随关卡递增；按三行簇堆叠布局（行 y=[210,10,-200]，每行 4/2/3 簇共 9 簇，簇内 2~3 张小幅错位 ±26px，zIndex 递增），最后计算初始遮挡状态 |
| `cardList` / `slotList` | 场上一维卡牌列表（无网格） / 底部卡槽（最大 7 张） |
| `updateBlockedState()` | 遮挡判定：被任意 zIndex 更高的卡覆盖 >30% 面积则 `isBlocked=true`（置灰不可点） |
| `pickCard(cardId)` | 核心交互：校验 → 移出场上入卡槽 → 卡槽内 3 张同 type 连续相邻（i,i+1,i+2）才消除 → 遮挡刷新 → 胜负判定 |
| `undo()` | 撤销道具：卡槽最后一张放回场上原位（posX/posY 未变） |
| `shuffleBoard()` | 洗牌道具：场上卡牌 type Fisher-Yates 洗匀（位置/zIndex 不变，各 type 数量不变） |
| `getHintCardId()` | 提示道具：优先返回与卡槽内同 type 的可点击卡 id |
| `score` | 每组消除 +10 |

**事件**（`CardGameEvents`，Model 只 emit，View/Controller 监听）：
`PICK_SUCCESS` / `PICK_FAIL` / `ELIMINATE` / `BOARD_REFRESH` / `GAME_WIN` / `GAME_FAIL` / `UNDO` / `SHUFFLE`

**消除规则要点**：仅卡槽内**连续相邻**的三张同 type 才消除；非相邻的三张同类不消除（用户明确要求的最终形态）。

### 4.2 GridView.ts（棋盘视图）

- `onLoad` 运行时兜底清理：销毁 Grid 上遗留的 cc.Mask / cc.Graphics，Grid 归位 (0,0)、锚点 (0.5,0.5)——**即使场景文件被编辑器回存覆盖也能正常渲染**。
- `initBoard(cards)`：清空重建三层 —— 装饰层（天蓝底 + 云朵 + 水波纹 + 主题背景 cover 铺满）/ 卡槽层（7 个浅色空槽，无底板）/ 卡牌层（按 zIndex 从低到高创建，保证高层压在上方）。
- 点击回调：被遮挡的卡直接忽略（置灰不响应）；未遮挡卡调用 `controller.pickCard(card.id)`。
- 动画（事件驱动）：`handlePickSuccess`（飞槽 + 缩小 0.66）、`handleEliminate`（缩小淡出 + 补位）、`handleUndo`（飞回原位恢复大小）、`handleShuffle`（销毁重建场上卡牌）、`handleHint`（目标卡放大脉冲两次）。
- `setPaused(true)`：暂停期间屏蔽点击。

### 4.3 CardView.ts（单卡视图）

- 外观：Graphics 绘制投影层 + 奶油底 + 金色描边 + 顶部金色标题条（宽约 70% 卡宽）+ 类型贴图（imgNode）+ 底部名称 Label。
- 贴图加载走 `ThemeManager.loadPieceFrame(type)`，失败回退兜底圆盘（同一节点先移除 Sprite 再画 Graphics）。
- `setBlockedVisual(blocked)`：置灰时整卡 UIOpacity 130。

### 4.4 GameController.ts（主控制器 + UI 构建）

- `onLoad`：`debug.setDisplayStats(false)` 关闭引擎性能统计面板（预览模式的 FPS/Texture Memory 乱码）→ `setTheme('Duck')` → 读 `LevelSession` 选关 id → `scheduleOnce(0.05)` 后 `initLevel`（等 Canvas 对齐完成）。
- 构建 UI（全部运行时创建）：顶部纯文字信息（TopInfo，Widget top=104）、道具栏（PropBar，bottom=100）、底部胶囊（BackLevelBtn，bottom=16）、每日签礼、头像、暂停按钮。
- 倒计时：`update(dt)` 中递减，归零判负；延时道具 +30s。
- 道具点击 `onPropTap(key)`：扣次数，效果转交 Model（hint/shuffle/undo/time），次数用完置灰（UIOpacity 110）。
- 结算面板：胜利「返回关卡 + 下一关」，失败「返回关卡 + 重新开始」；通关保存 3 星进度（LevelProgress）。
- `ensureHud` 已废弃不再调用（顶部面板按用户要求移除）。

---

## 5. 主题（换皮）系统

### 5.1 资源目录约定

```
assets/resources/Themes/<ThemeName>/
├── background.jpg       # 可选：池塘背景图（cover 模式铺满全屏）
├── pieces/level_N.jpg   # 1..MAX_CARD_TYPE 卡牌类型贴图
└── fonts/primary.ttf    # 可选：卡通字体
```

### 5.2 加载机制（ThemeManager.ts 单例）

1. `loadPieceFrame(type)` / `loadBackgroundFrame()` 均带缓存；资源缺失返回 null（View 回退兜底绘制），**保证游戏永不因缺资源而崩溃**。
2. **加载路径必须包含 `/spriteFrame` 后缀**（如 `Themes/Duck/pieces/level_1/spriteFrame`），否则加载失败回退旧资源——这是历史踩过的坑。
3. **jpg 的 .meta 文件里 `userData.type` 必须是 `"sprite-frame"`**；若是 `"texture"` 则不会生成 spriteFrame 子资源，`resources.load('.../spriteFrame')` 会报 "Bundle resources doesn't contain"。修改/替换 jpg 后要检查 meta。
4. `applyFont(label)` 给 Label 动态应用主题字体；`hexToColor(hex, alpha)` 供 UI 从调色板（`palette`）取色。
5. 换皮流程 = 复制并替换 Themes 文件夹 + 改一处 `setTheme('NewName')`，代码零改动（如 `Cat`、`Fruit` 主题）。

---

## 6. 调试与验证

### 6.1 类型检查（无脚本构建，每次代码改动后运行）

工作目录 `d:\mini-app\kaixinxiaoxiaole`：

```powershell
& "$env:TEMP\tscheck\node_modules\.bin\tsc.cmd" --ignoreConfig --noEmit --target ES2015 --module commonjs --strict false --skipLibCheck --experimentalDecorators --outDir "$env:TEMP\tscheck\out" "temp/declarations/cc.d.ts" "assets/Script/Model/CardModel.ts" "assets/Script/Model/CardGameModel.ts" "assets/Script/Model/ConstValue.ts" "assets/Script/Model/Level/LevelConfig.ts" "assets/Script/Utils/AudioUtils.ts" "assets/Script/Utils/ThemeManager.ts" "assets/Script/View/CardView.ts" "assets/Script/View/GridView.ts" "assets/Script/Controller/GameController.ts" "assets/Script/Controller/LevelSelectController.ts" "assets/Script/Controller/LoginController.ts"
```

（若 `$env:TEMP\tscheck` 未装 typescript：`npm install --no-save --prefix "$env:TEMP\tscheck" typescript`）

### 6.2 编辑器预览与手机真机调试

- Cocos 编辑器打开项目 → 预览（端口 7456）。
- 手机同 WiFi 访问 `http://192.168.110.142:7456/?t=随机数`（换参数防缓存）。
- 编辑器预览模式自动注入 eruda / vConsole 调试工具（LoginController 注入 eruda；预览页有绿色 vConsole 按钮），正式构建不受影响。
- **调 UI 时建议用浏览器手机竖屏视口（如 390x844）模拟真机效果**。

### 6.3 编辑器协作三大坑（重要，踩过的）

1. **编辑器会把内存里的旧场景保存覆盖磁盘修改**：改场景 JSON 后，若编辑器弹出"场景已修改是否重新加载"必须选重新加载，绝不能保存旧状态。因此布局兜底做在了 GridView.onLoad（运行时强制清理）。
2. **编辑器失焦时不重新编译脚本**：改完 TS 后必须点一下编辑器窗口让其获得焦点重新编译，否则预览/手机跑的是旧代码（症状：改了没生效、旧 UI 还在）。
3. **Grid 上绝对不能有 cc.Mask**（会把所有子内容裁剪成 630x630 小块）；Grid 位置/锚点必须 (0,0)/(0.5,0.5)。

---

## 7. 当前状态与已知事项

1. **道具已实装**：提示/洗牌/撤销/延时均已可用（Model 方法 + View 动画 + Controller 次数管理）。
2. **难度递进（粗略）**：`tripleCount = 6 + levelId`、`typeCount` 随关卡递增；可进一步细化。
3. **棋子贴图为 jpg 白底**：如需透明底，转换为 PNG 抠白底后同名覆盖，代码无需改动（注意检查 meta 的 sprite-frame 类型）。
4. **背景图水印**：`background.jpg` 右下角有轻微 AI 生成水印。
5. **死局检测**：未实装。卡槽满即判负；可扩展"无可消除三连时自动洗牌或提示"。
6. **字体**：`fonts/primary.ttf` 未放入时 Label 使用系统默认字体。
7. **场景遗留节点**：Game.scene 的 Canvas 下有 GameHUD（已隐藏不用）、audioButton 等遗留节点，均为运行时隐藏/忽略。

---

## 8. 扩展指南

- **新增卡牌类型**：在 [CardModel.ts](assets/Script/Model/CardModel.ts) 的 `CARD_TYPE_NAMES` 追加名称、更新 `MAX_CARD_TYPE`，并补 `pieces/level_N` 贴图。
- **新增主题**：复制 `resources/Themes/Duck` → 替换图片（检查 meta）→ `setTheme('NewName')`。
- **调整难度**：`CardGameModel.init` 中 `tripleCount` / `typeCount` / 行簇分布 `rowClusterCounts` / 抖动幅度。
- **新增道具**：Model 加方法 + 事件 → GridView 加 handleXxx 动画 → Controller 的 `PROP_DEFS` 加定义、`onPropTap` 加分支。
- **调整卡槽容量**：`ConstValue.SLOT_COUNT`（Model 的 `maxSlot` 默认 7，需同步）。
- **接入死局救援**：`pickCard` 的 BOARD_REFRESH 后检查卡槽内是否存在可配对组合，为 false 时提示使用洗牌道具或自动洗牌。
