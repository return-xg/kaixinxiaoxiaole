# 抓鸭啦（kaixinxiaoxiaole）

使用 **Cocos Creator 3.8.6 + TypeScript** 编写的卡牌堆叠收集小游戏（玩法类似《羊了个羊》/《抓鸭啦》）。

本仓库已由经典三消模板彻底改造为**卡牌堆叠 + 点击收集 + 相邻三连消除**玩法，三消与拖拽合成相关旧代码均已废弃移除。

---

## 玩法简介

- 点击未被遮挡的卡牌，飞入底部 7 格卡槽
- 卡槽中 **3 张同类型且连续相邻**的卡牌自动消除
- 场上卡牌清空即胜利；卡槽满 7 张且未消除即失败
- 每关 180 秒倒计时；道具：提示 / 洗牌 / 撤销 / 延时（各 1 次）
- 关卡难度递进：三元组数量与卡牌类型数随关卡增长

详细设计见 [PROJECT_DOC.md](PROJECT_DOC.md)。

---

## 环境要求

- Cocos Creator：**3.8.6**（推荐使用同版本打开，避免资源/序列化格式差异）
- 操作系统：Windows / macOS 均可（本仓库示例路径以 Windows 为主）

> 说明：该工程使用 Creator 3.x 的项目结构，根目录包含 `package.json`（其中 `creator.version = 3.8.6`）。

---

## 快速开始（打开与运行）

1. 安装并启动 **Cocos Creator 3.8.6**
2. 在 Creator 中选择 **打开项目（Open Project）**，选择本仓库根目录
3. 进入编辑器后，打开场景：
   - `assets/Scene/Login.scene`（登录/加载入口）
   - `assets/Scene/Level.scene`（选关）
   - `assets/Scene/Game.scene`（游戏主场景）
4. 点击编辑器顶部 **预览（Preview）/ 运行** 进行调试

### 场景流转说明（便于理解工程入口）

- `Login.scene` 里的 `LoginController` 预加载并切换到选关场景
- `Level.scene` 里的 `LevelSelectController` 选择关卡，经 `LevelSession` 传递关卡 id
- `Game.scene` 里的 `GameController` 初始化 `CardGameModel`，并驱动 `GridView` 渲染与交互

### 手机真机调试

- 编辑器开预览后，手机同 WiFi 访问 `http://<局域网IP>:7456/?t=随机数`（换参数防缓存）
- 预览模式自动注入 eruda / vConsole 调试工具，正式构建不受影响

---

## 构建发布

在 Creator 3.8.6 中打开：**项目（Project） → 构建发布（Build）**，选择目标平台并构建。

由于 Creator 的构建面板与平台选项会随版本变化，建议以编辑器内面板为准。

---

## 目录结构

### 资源

- `assets/Scene/`：场景（`Login.scene` / `Level.scene` / `Game.scene`）
- `assets/resources/`：运行时加载资源
  - `Themes/Duck/`：Duck 主题贴图（背景 + 卡牌 pieces/level_1~5）
  - `levels.json`：关卡配置
- `assets/Prefabs/`：预制体
- `assets/Music/`：音效与 BGM

### 脚本（TypeScript）

- `assets/Script/Controller/`：控制层（GameController、LoginController、LevelSelectController）
- `assets/Script/Model/`：数据与规则（CardModel、CardGameModel、ConstValue、Level/*）
- `assets/Script/View/`：视图与表现（GridView、CardView）
- `assets/Script/Utils/`：工具类（ThemeManager、AudioUtils、Toast、ResourceLoader）

### 代码分层约定

- **Model 只 emit 事件**，View/Controller 监听后驱动动画（Model 不接触 UI 节点）
- 关卡流程：`LoginController` → `LevelSelectController`（+ `LevelSession`）→ `GameController`

---

## 更新记录

2018/01/20 升级工程到 `cocos creator` `v1.8.1`  
2018/07/01 增加一些音效  
2019/01/30 升级工程到 `cocos creator` `v2.0.7`  
2025/12/27 升级工程到 `cocos creator` `v3.8.6`，改用 `TypeScript`  
2026/11/25 玩法重构为卡牌堆叠收集（《抓鸭啦》式）：一维卡牌列表、三行簇堆叠布局、卡槽连续三连消除、道具系统、主题换皮；彻底移除三消与拖拽合成旧代码
