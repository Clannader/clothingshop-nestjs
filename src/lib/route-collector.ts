/**
 * Create by oliver.wu 2026/12/23
 */
/**
 * Express 路由栈收集器
 *
 * 用途:NestJS 启动完成后,把底层 Express 的完整路由栈(layer 树)
 *      收集成 JSON 友好的树形结构,供 single.app.ts 写入 router.json,
 *      用于统计所有已注册的路由。
 *
 * 调用时机:NestFactory.create 返回时路由已全部注册完成,
 *          SwaggerModule.setup 也在其调用时挂载,
 *          因此放在 Swagger setup 之后、app.listen 之前即可拿到完整数据。
 *
 * 输出格式(树形,字段名沿用原手写遍历代码):
 *   { orgPath, regexp, name?, methods?, fullPath?, children? }
 *   - 路由层(layer.route 存在):methods 取自 route.methods,
 *     children 展开为各 handler 层(每个 handler 层带自己的单个方法)
 *   - 嵌套 router 层(layer.handle.stack 存在):children 递归展开子栈
 *   - 普通中间件层:只有 orgPath + regexp + fullPath(+ name),不带 children
 *   - children 为空时不输出该字段
 *
 * 底层依赖说明(Express 5.3.0 把路由委托给独立 router 包):
 *   - Layer 源码在 node_modules/router/lib/layer.js,
 *     其构造函数带有手工补丁 this.orgPath = path。
 *     若输出里 orgPath 全为空串,说明 router 包的 orgPath 补丁被 npm install 冲掉,
 *     需按 node_modules/router/lib/layer.js 的 Layer 构造函数补回 this.orgPath = path
 *     (代码里对路由层兜底回退到 route.path,中间件/嵌套 router 层则无法恢复)。
 *   - router 2.x 的 Layer 已无 regexp 属性(改为 matchers 闭包),
 *     regexp 通常为空串,以 orgPath 为准。
 *   - Express 5 用 instance.router(getter),Express 4 用 instance._router,两者兼容。
 */
import type { NestExpressApplication } from '@nestjs/platform-express';

/** 路由栈节点:与 router.json 输出结构一一对应 */
export interface RouteStackNode {
  /** 层的原始挂载路径 */
  orgPath: string;
  /** 层匹配正则字符串(router 2.x 通常为空串) */
  regexp: string;
  /** handler 函数名(匿名函数不输出) */
  name?: string;
  /** HTTP 方法列表(路由层为 route.methods 的键,handler 层为单个方法) */
  methods?: string[];
  /** 从根开始的完整路径 */
  fullPath?: string;
  /** 子层(为空时不输出该字段) */
  children?: RouteStackNode[];
}

/** router 包 Layer 的宽松类型:只声明本文件用到的字段 */
interface RouterLayer {
  orgPath?: unknown;
  regexp?: RegExp;
  name?: string;
  method?: string;
  handle?: { stack?: RouterLayer[] };
  route?: RouterRoute;
}

/** router 包 Route 的宽松类型 */
interface RouterRoute {
  path?: unknown;
  methods?: Record<string, boolean>;
  stack?: RouterLayer[];
}

/** Nest 使用的 Express 实例:Express 5 为 router(getter),Express 4 为 _router */
interface ExpressInstance {
  router?: { stack?: RouterLayer[] };
  _router?: { stack?: RouterLayer[] };
}

/** router 包给匿名 handler 的默认名,无信息量,不输出 */
const ANONYMOUS_NAME = '<anonymous>';
/** route.all() 注册的 handler 层没有 method,与 route.methods 的键名对齐用 _all 表示 */
const ALL_METHODS = '_all';

/**
 * 收集 Express 完整路由栈
 * @param app NestExpressApplication 实例
 * @returns 根层节点数组,每层含 orgPath/regexp/fullPath,路由层与嵌套 router 层带 children
 */
export function collectExpressRoutes(
  app: NestExpressApplication,
): RouteStackNode[] {
  const instance = app.getHttpAdapter().getInstance() as ExpressInstance;
  const router = instance.router ?? instance._router;
  return walkStack(router?.stack, '');
}

/**
 * 递归遍历 layer 栈
 * @param stack 待遍历的 layer 数组(undefined/非数组时返回空数组)
 * @param parentPath 父级完整路径(根为空串)
 */
function walkStack(
  stack: RouterLayer[] | undefined,
  parentPath: string,
): RouteStackNode[] {
  if (!Array.isArray(stack)) {
    return [];
  }
  return stack.map((layer) => buildNode(layer, parentPath));
}

/**
 * 把单个 layer 转成节点:基础字段 + 按层类型补 methods/children
 */
function buildNode(layer: RouterLayer, parentPath: string): RouteStackNode {
  const node = createBaseNode(layer, parentPath);
  if (layer.route) {
    node.methods = Object.keys(layer.route.methods ?? {});
  }
  const children = resolveChildren(layer, node.fullPath);
  if (children.length > 0) {
    node.children = children;
  }
  return node;
}

/**
 * 构造节点基础字段:orgPath + regexp + fullPath(+ 有意义的 handler 名)
 */
function createBaseNode(
  layer: RouterLayer,
  parentPath: string,
): RouteStackNode {
  const orgPath = resolveOrgPath(layer);
  const node: RouteStackNode = {
    orgPath,
    regexp: layer.regexp?.toString() ?? '',
    fullPath: smartJoinPath(parentPath, orgPath),
  };
  const name = resolveHandlerName(layer);
  if (name) {
    node.name = name;
  }
  return node;
}

/**
 * 按层类型展开子层:路由层展开 handler 链,嵌套 router 层递归子栈,普通中间件层无子层
 */
function resolveChildren(
  layer: RouterLayer,
  fullPath: string,
): RouteStackNode[] {
  if (layer.route) {
    return walkRouteStack(layer.route.stack, fullPath);
  }
  const handle = layer.handle;
  if (handle && Array.isArray(handle.stack)) {
    return walkStack(handle.stack, fullPath);
  }
  return [];
}

/**
 * 展开路由层(Route)下的 handler 层,每层只带自己的 HTTP 方法
 */
function walkRouteStack(
  stack: RouterLayer[] | undefined,
  parentPath: string,
): RouteStackNode[] {
  if (!Array.isArray(stack)) {
    return [];
  }
  return stack.map((layer) => buildHandlerNode(layer, parentPath));
}

/**
 * handler 层节点:基础字段 + 单个 HTTP 方法(all 注册时记为 _all)
 */
function buildHandlerNode(
  layer: RouterLayer,
  parentPath: string,
): RouteStackNode {
  const node = createBaseNode(layer, parentPath);
  node.methods = [layer.method ?? ALL_METHODS];
  return node;
}

/**
 * 取层的原始路径:优先 orgPath 补丁,路由层回退到 route.path,其余兜底空串
 */
function resolveOrgPath(layer: RouterLayer): string {
  return toPathString(layer.orgPath ?? layer.route?.path);
}

/**
 * handler 函数名有意义时才输出(匿名函数统一为 <anonymous>,无信息量)
 */
function resolveHandlerName(layer: RouterLayer): string | undefined {
  const name = layer.name ?? '';
  return name && name !== ANONYMOUS_NAME ? name : undefined;
}

/**
 * 把 layer 路径归一为字符串:Express 允许 string/RegExp/string[] 三种写法
 */
function toPathString(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => toPathString(item)).join('|');
  }
  if (value instanceof RegExp) {
    return value.toString();
  }
  return '';
}

/**
 * 拼接完整路径:parentPath 为 '/' 或空时直接用 orgPath,消除重复/首尾斜杠,保证以 '/' 开头
 */
function smartJoinPath(parentPath: string, orgPath: string): string {
  const parent = parentPath.replace(/^\/+|\/+$/g, '');
  const child = orgPath.replace(/^\/+|\/+$/g, '');
  const joined = parent && child ? `${parent}/${child}` : parent || child;
  return joined ? `/${joined}` : '/';
}
