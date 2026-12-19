# Mumu · 3D 手势圣诞树

[打开圣诞树](https://susan9009.github.io/mumu-christmas-tree/) · [显示操作按钮](https://susan9009.github.io/mumu-christmas-tree/?controls=1)

按 **H** 显示或隐藏操作按钮。点击「开启手势」并允许使用摄像头，按 **P** 单独切换手势预览。手机或平板可以直接打开上面的「显示操作按钮」链接。建议使用支持 WebGL 2 的新版 Chrome 或 Edge。

| 单手动作 | 画面 |
| --- | --- |
| 握拳 | 聚成圣诞树 |
| 张掌 | 散开并自动旋转 |
| 拇指和食指末节交叉，其余三指收起 | 旋转的立体爱心 |
| 伸直食指和中指比耶 | 粒子组成 I LOVE YOU |
| 拇指和食指先分开再捏合，另外至少两指伸展 | 抓取照片，松开收回，再捏合切换下一张 |

## 你的相册

第一次打开时相册为空。在「我的相册」中可一次添加多张照片。双击树上的照片放大，按左右方向键切换，按 Esc 退出。摄像头只在你主动开启后使用。手势识别在浏览器中运行，照片保存在浏览器的 IndexedDB 中。应用不上传照片或摄像头画面。分享网址不会分享你的相册。请保留照片原件，清除站点数据会清空本地相册。

## 本地开发

使用 Node.js 24 和 npm，在仓库根目录依次运行下列命令。

```sh
npm ci
npm run build
npm start
```

访问 http://127.0.0.1:5188/ 。开发时使用 npm run dev。单元测试运行 npm test。安装 Chrome 后可运行 npm run test:gestures 做模拟手势回放，或在本地服务启动后运行 npm run test:browser 检查相册和渲染。

## 发布

GitHub Pages 从 main 分支的 docs 目录发布。更新时运行 npm run build，将生成的 dist 内容同步到 docs，保留 .nojekyll 和 THIRD-PARTY-NOTICES.txt。模型、WASM、字体和环境贴图均随站点提供。Windows 便携版的启动器源文件在 packaging 中，运行时单独分发。

## 致谢

Created by: Mumu Al

基于 [dongkui555/christmas-tree](https://github.com/dongkui555/christmas-tree) 和 [moleculemmeng020425/christmas-tree](https://github.com/moleculemmeng020425/christmas-tree) 扩展手势、相册、场景和性能优化。上游 README 标注 MIT。

- [MediaPipe Gesture Recognizer](https://ai.google.dev/edge/mediapipe/solutions/vision/gesture_recognizer)
- [Dikhololo Night](https://polyhaven.com/a/dikhololo_night) · Greg Zaal / Poly Haven
- [Great Vibes 字体许可](public/scene/GreatVibes-OFL.txt) · [第三方声明](docs/THIRD-PARTY-NOTICES.txt)
