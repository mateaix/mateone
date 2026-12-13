# 在自己的电脑上启动 MateOne

如果你已经拿到团队的工作台网址，直接打开并登录，接着看[如何接入模型](../models/models.md)。下面的步骤适合手里有项目源码、想自己运行一套工作台的人。

[桌面应用](desktop.md) · [GitHub](https://github.com/mateaix/mateone) · [Releases](https://github.com/mateaix/mateone/releases)（公开访问暂不可用）

## 启动工作台

准备好带 Compose 的 Docker。先启动 Docker，再打开终端进入 MateOne 仓库根目录。这个目录下能看到 `docker-compose.yml`、`apps` 和 `rust`。

```bash
docker compose up --build -d
docker compose ps
```

第一次构建需要下载依赖。执行完第二条命令后，在列表里找 `postgres`、`mateone-java`、`mateone-rust` 和 `mateone-web`。如果某一项反复重启，先看[启动排查](../support/help.md)，不用重新下载整个仓库。

打开 [http://127.0.0.1:3000](http://127.0.0.1:3000)。能看到登录表单，说明浏览器已经能访问工作台。想保存团队会话时，注册或登录对应后端的账号。想先看看界面，可以点「跳过登录（本机模式）」。

![登录页。使用团队服务时，请先核对下方的远程 Java 后端配置。](../../../public/screens/zh-CN-login.png)

只在 Docker 里运行服务时，先选「设置 → 通用与外观 → 仅远程后端」。这里的「远程」表示浏览器通过后端访问服务，即使容器就在这台电脑上也可以这样选。

接着配置模型，发送一条「请回复收到」。看到完整回复，才说明从浏览器到模型的请求走通了。容器不包含模型权重，也不会自动挂载你的项目。

> 这套默认配置用于开发试用。不要把带默认凭证的数据库、执行服务或管理接口直接开放到公网。

## 接入本机项目

如果只想聊天，可以跳过这步。需要看本机 Git 差异或调用电脑上已有的 CLI 时，先打开设置，检查「执行面」的在线状态。桌面端已经启动本机服务时，无需再开一份。

还没启动的话，安装 Rust 工具链，在仓库根目录另开一个终端，运行以下命令并保持窗口打开。

```bash
cd rust
cargo run -p mateone-cli -- daemon --bridge-port 8081 --runtime-port 8082 --relay-port 8083 --mcp-port 8084
```

回到「通用与外观」，切换成混合模式并刷新。新建对话，选一个熟悉的目录，用 `/files` 看看有没有项目的 README。看到了正确的文件，才适合把后面的审查任务交给它。

容器默认映射 4900–4903，本机服务使用 8081–8084。把地址改到容器端口，并不会让容器自动获得你电脑上的文件。

## 停止和恢复

回到放着 `docker-compose.yml` 的目录。当天用完运行 `docker compose stop`，下次运行 `docker compose start`，再打开原来的网址。

另开终端启动的本机引擎需在那个窗口按 Ctrl + C 停止。若第二天能聊天却看不到项目，先检查这个终端是否还在运行。
