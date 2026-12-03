# 本地 MongoDB 密码配置手册（访问控制启用指南）

---

## 1. 流程 A：单机实例 MongoDB4.2

最简单的一条路：建用户 → 开认证 → 重启 → 验证。

### A1. 建用户（趁当前无认证）

```powershell
& '~\MongoDB\Server\4.2\bin\mongo.exe' --port 27018
```

```js
use admin
db.createUser({
  user: "admin",
  pwd: passwordPrompt(),   // 回车后交互输入，避免密码留在 shell 历史
  roles: [ { role: "root", db: "admin" } ]
})

// 可选但推荐：业务库专用账号（应用不要用 root 连库）
use clothingshop
db.createUser({
  user: "app",
  pwd: passwordPrompt(),
  roles: [ { role: "readWrite", db: "clothingshop" } ]
})
```

### A2. 启用认证

编辑 `~\MongoDB\Server\4.2\bin\mongod.cfg`，找到注释行 `#security:`，替换为：

```yaml
security:
  authorization: enabled
```

> ⚠️ YAML 缩进必须是**两个空格**，不能用 Tab。

### A3. 重启服务

```powershell
Restart-Service MongoDB4.2
```

### A4. 验证

```powershell
# ① 免密执行命令应报错（not authorized / requires authentication）
& '~\MongoDB\Server\4.2\bin\mongo.exe' --port 27018 --quiet --eval "db.getSiblingDB('admin').runCommand({usersInfo:1})"

# ② 带凭据应成功并返回用户列表
& '~\MongoDB\Server\4.2\bin\mongo.exe' --port 27018 -u admin -p xxx --authenticationDatabase admin --quiet --eval "db.getSiblingDB('admin').runCommand({usersInfo:1})"
```

### A5. 应用连接串同步（开认证前必须做）

启用认证后，现有免密连接串立即失效。应用连接串改为：

```
mongodb://app:<密码>@ip:port/clothingshop?authSource=clothingshop
```

管理员日常登录：

```
mongodb://admin:<密码>@ip:port/admin?authSource=admin
```

---

## 2. 流程 B：副本集 rs0（27017 / 27019 / 27020）

副本集开认证**必须同时配置 keyFile**（成员之间互相认证用），否则成员之间无法互认、复制会中断。本机三个实例的配置一起改、一起重启最省事：只改其中一部分时，已开认证和未开认证的成员互相认证不了，过渡期间复制是断的。

### B1. 生成 keyFile

```powershell
node -e "console.log(require('crypto').randomBytes(756).toString('base64'))" | Out-File -FilePath '~\MongoDB\Server\keyFile.pem' -Encoding ascii -NoNewline
```

- 内容要求：去除空白后 6~1024 个 base64 字符（756 字节 → 1008 字符，合规）
- 三个实例共用**同一份**文件；路径与三份 cfg 中预留的注释路径一致（`~\MongoDB\Server\keyFile.pem`）

### B2. 在 PRIMARY 上建管理员（趁无认证，**重启前必做**）

```powershell
& '~\MongoDB\Server\mongodb-shell\bin\mongosh.exe' --port 27017
```

```js
use admin
db.createUser({
  user: "admin",
  pwd: passwordPrompt(),
  roles: [ { role: "root", db: "admin" } ]
})
```

如有应用连接 rs0，**在重启前**一并建业务账号（写法同 A1 的 `app`，在对应业务库上建），否则重启后应用没有可用账号；应用的连接串也要同时带上凭据和 `replicaSet=rs0`，例如：

```
mongodb://app:<密码>@ip1:port1,ip2:port2,ip3:port3/<库名>?replicaSet=rs0&authSource=<建该用户所在的库>
```

用户数据会经 OpLog 同步到两个 SECONDARY，重启后依然有效。

### B3. 三份配置一起修改

`7.0\bin\mongod.cfg`、`7.0-rs01\bin\mongod.cfg`、`7.0-rs02\bin\mongod.cfg` 三份文件中，把

```yaml
#security:
  #keyFile: ~\MongoDB\Server\keyFile.pem
```

替换为：

```yaml
security:
  authorization: enabled
  keyFile: ~\MongoDB\Server\keyFile.pem
```

### B4. 三个实例一起重启（管理员 PowerShell）

先两个 SECONDARY，最后 PRIMARY：

```powershell
Restart-Service MongoDB7.0-rs01
Restart-Service MongoDB7.0-rs02
Restart-Service MongoDB
```

重启过程中副本集会经历一轮选举，等约 10 秒再验证。

### B5. 验证

```powershell
# ① 带凭据走副本集连接串，确认三个成员状态正常
& '~\mongodb-shell\bin\mongosh.exe' "mongodb://ip:port/?replicaSet=rs0" -u admin -p --authenticationDatabase admin --eval "rs.status().members.map(m => m.name + ' : ' + m.stateStr)"

# ② 免密执行命令应报 requires authentication
& '~\mongodb-shell\bin\mongosh.exe' --port 27017 --eval "db.runCommand({usersInfo:1})"
```

预期：① 返回三个成员（一 PRIMARY 两 SECONDARY）；② 抛 `MongoServerError ... requires authentication`。

### 补救：localhost exception

若忘了 B2 就重启开了认证：只要库中**尚无任何用户**，从本机发起的连接允许在 `admin` 库上创建第一个用户（`mongosh --port 27017` 直连后执行 `db.createUser(...)`）。一旦存在用户，该例外立即关闭。

---

## 3. 后续日常操作

```js
// 修改密码（管理员登录后，在 admin 库执行）
use admin
db.changeUserPassword("admin", passwordPrompt())

// 新增业务账号
use clothingshop
db.createUser({ user: "<用户名>", pwd: passwordPrompt(),
  roles: [ { role: "readWrite", db: "clothingshop" } ] })

// 查看已有用户
db.getSiblingDB("admin").runCommand({ usersInfo: 1 })
```

角色速查：`readWrite`（指定库读写）/ `dbAdmin`（指定库管理）/ `root`（超管，仅 admin 库）。应用账号一律最小权限，`root` 只留给人工运维。

---

## 4. 回滚

- **流程 A**：把 `mongod.cfg` 的 `security:` 两行重新注释（或删除），`Restart-Service MongoDB4.2`
- **流程 B**：三份 cfg 同样恢复为 `#security:` 注释状态，三个实例一起重启
- 已创建的用户存放在 `admin.system.users` 集合中，回滚后仍保留（下次再开认证时直接生效，无需重建）

---
