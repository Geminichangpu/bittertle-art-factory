# 菖蒲美术工坊 · 三次元版

用于 ChatGPT 网页的 Tampermonkey（油猴）脚本，当前版本 **v1.6.5**。此仓库仅发布三次元版；二次元版将另行提供，尚未发布。

支持真人摄影提示词、参考图整套随机、按字段混合池、手动设定优先、本地同名 MD 图库、自动队列、记录与备份。

- [比特尔特岛官方免费版与小工具（百度网盘）](https://pan.baidu.com/s/1uUgluXU2MTgLQRiAUAfz6w?pwd=PTLT)
- [比特尔特岛官方 Steam 商店](https://store.steampowered.com/app/4304520/_/)

## 安装

1. 在浏览器安装并启用 [Tampermonkey](https://www.tampermonkey.net/)。
2. 打开 **[安装／更新脚本](https://raw.githubusercontent.com/Geminichangpu/bittertle-art-factory/main/bittertle-art-factory.user.js)**，在油猴页面确认安装或覆盖更新。
3. 打开或刷新 [ChatGPT](https://chatgpt.com/)，从网页右下角进入“菖蒲美术工坊 · 三次元版”。

已安装旧版的用户可以通过同一链接覆盖升级，原脚本标识和数据键保持不变。

## 更新

当前发布版是 **v1.6.5**。打开工坊面板即可查看浏览器正在运行的版本。若显示旧版本，请在油猴管理面板检查更新，或打开上方链接覆盖安装，再刷新 ChatGPT。脚本已配置固定的更新与下载地址。

通过旧文件名或本地文件安装过的用户，请用上方的新链接覆盖安装一次。向玩家分发时，直接发送该安装链接。

可直接发给玩家：

> 先安装油猴 Tampermonkey，再打开下方“菖蒲美术工坊 · 三次元版”脚本安装链接并点安装。打开或刷新 ChatGPT，右下角即可进入。已装旧版请用同一链接升级；之后可通过油猴检查更新。
>
> https://raw.githubusercontent.com/Geminichangpu/bittertle-art-factory/main/bittertle-art-factory.user.js

油猴官方说明：[安装脚本与查找渠道](https://www.tampermonkey.net/scripts.php) · [更新元数据](https://www.tampermonkey.net/documentation.php?locale=en&q=update_url)。

## 当前版本包含的修复

- 新增浏览器存档批量删除：在「参考图片」里选中要删除的副本，核对张数后确认，不影响本地原图与 MD。

- 修复发送后网页回填同一段提示词，导致批次结束时输入框仍留有文字的问题。
- 仅清理确认已发送、仍由脚本持有且没有被人工编辑的原文；人工输入、附件及切换会话后的内容受到保护。
- 修复编辑器填入时可能追加文字、重复通知输入事件的问题。
- 兼容从首页或项目首页首次发送后自动进入新聊天的情况。

## 参考图与 MD

1. 打开工坊，进入“管理参考图片”，点击“关联本地文件夹”选择存放参考图的目录。只提供临时读取的浏览器可用“选择本地文件夹”。
2. 把参考图上传到 GPT，附上 [photo.md 模板](photo.md) 内容，请 GPT 输出一段完整提示词，再按模板逐行提炼可独立抽取的标签。
3. 将完整提示词复制到模板的“提示词”段，标签按 `字段=内容` 放到“组合”段。保存为与图片同名的 UTF-8 Markdown，和原图放在同一个文件夹，例如 `example.webp` 配 `example.md`。
4. 回到工坊点击“刷新目录”。如果用的是临时读取，就重新选择同一个文件夹。加载后勾选参考图，预览整批提示词。

只读取配有同名 MD 的图片。图片从所选本地目录读取，不上传、不另存原图副本；参考图的文字设定用于组成提示词，不会自动把原图传给模型。

完整使用说明见 **[使用说明](docs/使用说明.md)**。版本变动见 [CHANGELOG](CHANGELOG.md)。

## 验证与反馈

v1.6.2 已通过 47 项 Node VM 和模拟编辑器检查，覆盖队列清理 27 项、编辑器与导航 20 项。实际网页生图需在浏览器中验证。

本地安装 Node.js 22 或更新版本后，可运行：

```sh
npm test
```

如出现网页适配问题，请在 [Issues](https://github.com/Geminichangpu/bittertle-art-factory/issues) 提供脚本版本、操作步骤和截图。分享截图前请自行检查是否含有不想公开的聊天内容。
