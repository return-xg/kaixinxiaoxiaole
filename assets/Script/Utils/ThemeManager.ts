import { SpriteFrame, Font, JsonAsset, Label, Color, resources, EventTarget } from 'cc';

/** 主题调色板：全部为柔和浅色系 */
export interface ThemePalette {
  mint: string;
  sky: string;
  cream: string;
  accent: string;
  text: string;
}

export const DEFAULT_PALETTE: ThemePalette = {
  mint: '#A9E8CF',
  sky: '#CBEAFF',
  cream: '#FFF6DA',
  accent: '#FFD97D',
  text: '#4A6B5D',
};

export const ThemeEvents = {
  THEME_LOADED: 'theme:loaded',
} as const;

/**
 * 主题管理器（换皮系统）：
 * - 主题资源放在 assets/Resources/Themes/<Name>/ 目录（resources 加载）
 * - 主题资源目录约定：
 *   Themes/<Name>/config.json          调色板等配置（可选）
 *   Themes/<Name>/background.png       棋盘背景底图（可选，缺省用 Graphics 绘制云朵/水波纹）
 *   Themes/<Name>/pieces/level_N.png   N 级棋子贴图（1..MAX_LEVEL，如 鸭蛋/小黄鸭/游泳鸭/戴帽鸭/鸭王）
 *   Themes/<Name>/fonts/primary.ttf    卡通字体（可选，如站酷快乐体）
 * - 换皮流程 = 复制 Themes 文件夹替换贴图 + setTheme('NewName')，代码零改动
 */
export class ThemeManager extends EventTarget {
  private static _instance: ThemeManager | null = null;

  static getInstance(): ThemeManager {
    if (!ThemeManager._instance) {
      ThemeManager._instance = new ThemeManager();
    }
    return ThemeManager._instance;
  }

  private _themeName: string = 'Duck';
  private _palette: ThemePalette = { ...DEFAULT_PALETTE };
  private _frameCache: Map<string, SpriteFrame> = new Map();
  private _font: Font | null = null;
  private _themePromise: Promise<void> | null = null;

  get themeName(): string {
    return this._themeName;
  }

  get palette(): ThemePalette {
    return this._palette;
  }

  /** 启动时调用一次；重复调用会复用同一次加载 */
  setTheme(themeName: string): Promise<void> {
    if (this._themePromise) {
      return this._themePromise;
    }
    this._themePromise = this.loadTheme(themeName)
      .then(() => {
        this.emit(ThemeEvents.THEME_LOADED, themeName);
      })
      .catch((err) => {
        console.warn(`ThemeManager: theme '${themeName}' load failed, keep defaults.`, err);
      });
    return this._themePromise;
  }

  private async loadTheme(themeName: string): Promise<void> {
    const json = await this.loadAsset<JsonAsset>(`Themes/${themeName}/config`);
    const cfg: any = json && json.json;
    if (cfg && cfg.palette) {
      this._palette = { ...DEFAULT_PALETTE, ...cfg.palette };
    }
    this._themeName = themeName;
  }

  private loadAsset<T>(path: string, type?: any): Promise<T> {
    const loader: any = resources;
    return new Promise((resolve, reject) => {
      if (type) {
        loader.load(path, type, (err: Error | null, asset: T) => {
          err ? reject(err) : resolve(asset);
        });
      } else {
        loader.load(path, (err: Error | null, asset: T) => {
          err ? reject(err) : resolve(asset);
        });
      }
    });
  }

  /**
   * 加载 N 级棋子贴图：resources.load(`Themes/Duck/pieces/level_${level}`, SpriteFrame)
   * 带缓存；主题贴图缺失时返回 null，由 View 用 Graphics 圆盘兜底
   */
  async loadPieceFrame(level: number): Promise<SpriteFrame | null> {
    if (level <= 0) {
      return null;
    }
    const path = `Themes/${this._themeName}/pieces/level_${level}/spriteFrame`;
    const cached = this._frameCache.get(path);
    if (cached) {
      return cached;
    }
    try {
      const frame = await this.loadAsset<SpriteFrame>(path, SpriteFrame);
      this._frameCache.set(path, frame);
      return frame;
    } catch {
      return null;
    }
  }

  /** 加载棋盘背景底图（可选资源，缺失返回 null） */
  async loadBackgroundFrame(): Promise<SpriteFrame | null> {
    const path = `Themes/${this._themeName}/background/spriteFrame`;
    const cached = this._frameCache.get(path);
    if (cached) {
      return cached;
    }
    try {
      const frame = await this.loadAsset<SpriteFrame>(path, SpriteFrame);
      this._frameCache.set(path, frame);
      return frame;
    } catch {
      return null;
    }
  }

  /** 给 Label 应用主题卡通字体（如站酷快乐体）；未配置字体时保持系统默认 */
  async applyFont(label: Label): Promise<void> {
    if (!this._font) {
      try {
        this._font = await this.loadAsset<Font>(`Themes/${this._themeName}/fonts/primary`);
      } catch {
        return;
      }
    }
    label.font = this._font;
  }

  /** hex（#RRGGBB）转 Color，可带透明度，方便从调色板取色 */
  hexToColor(hex: string, alpha: number = 255): Color {
    const color = new Color().fromHEX(hex);
    color.a = alpha;
    return color;
  }

}
