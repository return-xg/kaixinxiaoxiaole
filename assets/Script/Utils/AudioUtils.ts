import { _decorator, Component, AudioClip, AudioSource } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('AudioUtils')
export class AudioUtils extends Component {
    @property(AudioClip)
    public merge: AudioClip | null = null;

    @property(AudioClip)
    public swap: AudioClip | null = null;

    @property(AudioClip)
    public click: AudioClip | null = null;

    private audioSource: AudioSource | null = null;

    onLoad(): void {
        this.audioSource = this.node.addComponent(AudioSource);
    }

    playClick(): void {
        if (this.audioSource && this.click) {
            this.audioSource.playOneShot(this.click, 1);
        }
    }

    playSwap(): void {
        if (this.audioSource && this.swap) {
            this.audioSource.playOneShot(this.swap, 1);
        }
    }

    /** 合成成功音效；未配置专用音效时退化为交换音效 */
    playMerge(): void {
        if (this.audioSource && this.merge) {
            this.audioSource.playOneShot(this.merge, 1);
        } else {
            this.playSwap();
        }
    }
}
