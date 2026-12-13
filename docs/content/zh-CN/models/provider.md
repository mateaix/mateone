# 用 API Key 接入 GPT-6.3 Astra

先准备好 API Key 和你有权使用的模型 ID。这里以 [OpenAI 模型目录](https://developers.openai.com/api/docs/models)中的 GPT-6.3 Astra 为例。已经登录 Codex、想继续用原账号的读者可以直接看[本机工具](local.md)。

## 选择供应商

打开 **设置 → 模型供应商 → 添加供应商**，搜索 `OpenAI`。使用 OpenAI API Key 时选择 **OpenAI**。如果团队给的是 Azure 部署地址，请先问清部署名和协议，再选对应预设。

![同一个搜索词会列出多个结果。按密钥的签发来源选择。](../../../public/screens/zh-CN-presets.png)

选中预设后，名称、协议和地址会自动填入。可以把名称改成「OpenAI API」或「团队测试」，以后在对话里更容易分辨。密钥填在 **API Key** 一栏，不要粘贴到聊天框。

![OpenAI 预设会带入接口地址。请核对域名后再输入密钥。](../../../public/screens/zh-CN-provider.png)

## 核对地址和协议

直连 OpenAI 时，保留预设的 `https://api.openai.com/v1` 和 `openai-responses`。不要再把 `/responses` 拼到地址末尾。若使用公司网关，按管理员给出的 Base URL 和协议填写，尤其要保留团队指定的路径前缀。

![「接口协议」决定请求格式。先查服务提供的接口，再选对应项。](../../../public/screens/zh-CN-protocol.png)

看到 `/chat/completions` 选 `openai-chat`，看到 `/responses` 选 `openai-responses`。Anthropic Messages 对应 `anthropic`，Google GenAI 对应 `google-genai`。同一个供应商可能支持多种接口，模型名称本身不能决定协议。

## 探测、保存和试用

1. 点击 **探测连接**，查看返回的模型数量。探测可能更新协议和模型清单，保存前再核对一次。
2. 只供自己使用时，保持「允许被远程调用」关闭。点击 **保存**，在左侧重新选中刚命名的来源。
3. 找到 `gpt-6.3-astra`，回到「新建」选择它并发送一句短消息。如果清单里只有 `gpt-6-astra`，请把两个 ID 分开处理，按[手动添加模型](manage.md)补上新 ID。

![示例返回一个模型。绿色提示只代表探测结果，实际对话仍需验证。](../../../public/screens/zh-CN-probe.png)

如果探测不到清单，先确认该服务是否允许列出模型。部分网关只开放对话接口。这时向管理员核对完整模型 ID，再手动添加并试发。

## 从文件导入团队配置

点 **从文件导入**，选择 JSON 文件或粘贴下面的内容。先确认地址属于你信任的服务。这份示例只包含连接信息，导入后还需在「编辑配置」里补上自己的密钥。

```json
{
  "name": "OpenAI API",
  "protocolType": "openai-responses",
  "baseUrl": "https://api.openai.com/v1",
  "models": [
    "gpt-6.3-astra"
  ],
  "shareEnabled": false
}
```

![先预览地址、协议、模型和共享开关，再点「确认导入」。](../../../public/screens/zh-CN-file.png)

一份文件也可以包含多个对象，外层使用数组。条目会逐个创建。如果中途失败，先核对哪些已经出现在左侧，避免整份重复导入。团队共享的文件不要包含个人密钥。
