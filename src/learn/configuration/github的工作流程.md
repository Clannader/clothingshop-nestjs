# GitHub 工作流程

---

## 1. 查看项目 GitHub 的用户名和邮箱

```bash
git config user.name
git config user.email
```

---

## 2. 修改项目 GitHub 的用户名和邮箱

```bash
git config user.name "xxx"
git config user.email "xxx"
```

---

## 3. gitconfig 全局配置

```ini
[user]
    name = xxx
    email = xxx
[http]
    proxy = http://ip:port
```

---

## 4. 发布版本授权

在 npm 注册账号,cmd 进入项目的控制台输入 `npm adduser`,需要修改 npm 的指向地址为默认的 `https://registry.npmjs.org/`

如果之前设置过镜像需要删除,然后点击链接进行登录即可。

---

## 5. npmrc 配置

```ini
proxy=http://ip:port  # 设置代理
```

---

## 6. npm 设置镜像

> 地址可能不可用,需要重新网上找过才得。

```ini
registry=http://registry.npm.taobao.org/  https://registry.npmmirror.com/
sass_binary_site=https://registry.npmmirror.com/node-sass/
electron_mirror=https://registry.npmmirror.com/electron
```

---

## 7. Fork 他人项目时分支和 Tags 的问题

目前 fork 他人的项目时,没有把分支和 tags fork 过来,以前 github 的机制是会 fork 过来的,现在的机制不会再 fork 了。

如果需要 fork 分支过来,可以建一条和他人项目的相同名字的分支,然后通过自己的 pr 合并过来,如果有冲突可以执行：

```bash
git pull xxx/xxx.git branch号
```

> 发现可以通过 github 的命令合并他人项目的分支到自己的项目里面。

---

## 8. 项目配置相关

- 8. 项目中新增 `.npmrc` 可以覆盖全局的 `.npmrc` 配置
- 9. 项目中新增 `.github` 目录下的 `workflows` 可以指定 PR 和 push 分支时自动执行检测脚本
- 10. 项目中的 `.github` 还可以设置默认的 PR 检查列表
- 11. 项目中新增 `renovate.json` 可以让 github 的机器人自动更新最新依赖包版本
- 12. electron 项目的 build,第一次的时候需要使用管理员权限执行 `npm run build` 才能成功,后面的 build 可以使用 IDEA 执行

---

## 9. 远程获取别的项目分支

```bash
# 添加远程仓库
git remote add [仓库分类名:upstream] [原仓库URL]

拉取上流远程分支时不拉取 tags,避免本地仓库的 tags 被覆盖,造成本地仓库的 tags 乱掉。
例如: git remote add --no-tags upstream https://github.com/username/repository.git

# 获取目标仓库分支
git fetch [仓库分类名:upstream] [分支名]
```

```
.git文件目录新增config
[remote "upstream"]
	url = xxx
	fetch = +refs/heads/*:refs/remotes/upstream/*
	tagopt = --no-tags
[user]
	name = xxx
	email = xxx
```

## 10. 关于一次提交多个分支的快捷方式

```
查询git commit的hash值 git log --oneline, 获取某次提交的8位hash值, 然后执行下面的命令即可一次性提交多个分支.
git cherry-pick -n hash值1 hash值2 hash值3, 这样就可以把其他分支的提交合并到当前分支了, 这时候是应用更改未提交的状态
然后执行 git commit -m "xxx" 即可.
操作例子: 
git log <分支号> -3(-n 取前几条提交信息) --pretty=format:"%h|%ad|%an|%s"
// %h = 短 hash(截断的 SHA-1),%ad = 作者日期,%an = 作者,%s = 提交主题;要完整 40 位 hash 就用 %H
git log HEAD <分支号>   # 差异提交清单,确认它确实领先当前分支
git show <hash> --stat   # 看改动,按q退出
git branch --contains <hash>    # 确认它只存在于某个分支,尚未进入当前分支

最简单写法: git log -1 --oneline <分支号> # 只看 tip 一行,查看结果为commit包含在哪些分支上
git rev-parse --short <分支号> # 只输出 hash 本身
查看2分支差异的hash值: A领先B的提交 git rev-list --abbrev-commit B..A ,查看完整hash值删除参数 --abbrev-commit即可
这个命令列出详细差异信息 git cherry -v B A
```

```
最终测试步骤如下:
需求: 把分支A的提交合并到另一个分支B上,只需要分支A和分支C的差异记录
对于修改一个同样的问题,需要合并到不同的Hotfix分支上时,就可以使用以下命令,只需要再某个分支上改好,其他分支获取提交变更就行
例如: 需要合并Hotfix A, Hotfix B, Hotfix C 分支,那么我们先在 Hotfix A 分支上修改好,正常提交PR
修改Hotfix B时, 执行git rev-list --abbrev-commit HotfixB..HotfixA,获取差异的hash值,hash值排序是从最新到最旧的顺序
然后执行git cherry-pick -n (最旧到最新,反过来)hash值1 hash值2 hash值3, 这样就可以把其他分支的提交合并到当前分支了, 这时候是应用更改未提交的状态
如果想回退git cherry-pick --abort, 这样就可以回退到未执行git cherry-pick之前的状态了
然后就可以执行 git commit -m "xxx" 即可.
```