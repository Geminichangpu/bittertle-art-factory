# 菖蒲 · 美术工厂

用于 ChatGPT 网页的 Tampermonkey（油猴）脚本，当前版本 **v1.6.1 · 三次元独立版**。

支持真人摄影提示词、参考图整套随机、按字段混合池、手动设定优先、本地同名 MD 图库、自动队列、记录与备份。

## 安装

1. 在浏览器安装并启用 [Tampermonkey](https://www.tampermonkey.net/)。
2. 打开 **[安装／更新脚本](https://raw.githubusercontent.com/Geminichangpu/shobu-art-factory/main/shobu-art-factory.user.js)**，在油猴页面确认安装。
3. 打开或刷新 [ChatGPT](https://chatgpt.com/)，从网页右下角进入“菖蒲 · 美术工厂”。

已安装旧版的用户，也请先通过上面的链接升级到 v1.6.1。脚本名称、命名空间及原有数据键保持一致；正常覆盖安装会接续原有设定。不要卸载后重装，也不要同时启用两份脚本。

## 更新

v1.6.1 已加入固定的 `@updateURL` 和 `@downloadURL`。以后在这个仓库发布更高版本后，油猴会按其更新设置检查；也可以在油猴管理面板手动检查更新，或重新打开安装链接。

旧版通过本地文件安装、尚无更新地址的用户，需要手动安装本版一次。发布到 GitHub 并不等于上架 Greasy Fork：**目前未在 Greasy Fork 上架，请向玩家分发上面的安装链接，不要让玩家按名称搜索。**

可直接发给玩家：

> 先安装油猴 Tampermonkey，再打开下方“菖蒲 · 美术工厂”脚本安装链接并点安装。打开或刷新 ChatGPT，右下角即可进入。已装旧版请用同一链接升级；之后可通过油猴检查更新。
>
> https://raw.githubusercontent.com/Geminichangpu/shobu-art-factory/main/shobu-art-factory.user.js

油猴官方说明：[安装脚本与查找渠道](https://www.tampermonkey.net/scripts.php) · [更新元数据](https://www.tampermonkey.net/documentation.php?locale=en&q=update_url)。

## v1.6.1 修复

- 修复发送后网页回填同一段提示词，导致批次结束时输入框仍留有文字的问题。
- 仅清理确认已发送、仍由脚本持有且没有被人工编辑的原文；人工输入、附件及切换会话后的内容受到保护。
- 修复编辑器填入时可能追加文字、重复通知输入事件的问题。
- 兼容从首页或项目首页首次发送后自动进入新聊天的情况。

本次没有调整参考图整套／混合、关键词库、手动优先及本地目录的生成逻辑。

## 参考图与 MD

下载 [photo.md 空白模板](photo.md)，与图片放在同一目录。例如 `example.webp` 配 `example.md`，也支持 `example.webp.md`。

只读取配有同名 MD 的图片。图片从所选本地目录读取，不上传、不另存原图副本；参考图的文字设定用于组成提示词，不会自动把原图传给模型。

完整使用说明见 **[使用说明](docs/使用说明.md)**。版本变动见 [CHANGELOG](CHANGELOG.md)。

## 验证与反馈

v1.6.1 对实际脚本进行了 Node VM 与模拟编辑器检查：队列清理 27 项、编辑器与导航 20 项，共 47 项通过。未以这些测试代替实际网页生图验证，也未通过测试发送生图请求。

本地安装 Node.js 22 或更新版本后，可运行：

```sh
npm test
```

如出现网页适配问题，请在 [Issues](https://github.com/Geminichangpu/shobu-art-factory/issues) 提供脚本版本、操作步骤和截图。分享截图前请自行检查是否含有不想公开的聊天内容。
