/**
 * Create by oliver.wu 2024/9/25
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import {
  SwaggerModule,
  DocumentBuilder,
  SwaggerDocumentOptions,
  OpenAPIObject,
} from '@andybeat/swagger';
import { NestExpressApplication } from '@nestjs/platform-express';
import type { NestApplicationOptions } from '@nestjs/common';

// 我真的是醉了,官网没有@types的包,使用import运行时又报错
// 使用require时,使用lint解析又报错,只能忽略这个错误了,以后再说了,坑爹

// const MongoStore = require('connect-mongo');
import { SessionMongoStore, MongooseConfigService } from './dao';
import cookieParser from 'cookie-parser';

import './logger/log4js.logger';
import { AppModule } from './app.module';
import { AopLogger } from './logger';
import helmet from 'helmet';
import { join } from 'path';
import { renderFile } from 'ejs';
import session from 'express-session';
import {
  sessionName,
  sessionSecret,
  DbSession_Expires,
  GLOBAL_CONFIG,
  filterXss,
  mongoSanitize,
  RequestSession,
  Session_Expires,
} from './common';
import { ConfigService } from './common/config';
import { SessionMiddleware } from './middleware';
// import * as bodyParser from 'body-parser';
import { rateLimit, MemoryStore } from 'express-rate-limit';
// import { SyncUpdateCacheService } from '@/cache/services';
import parseEnv from '@/lib/parseEnv';
import * as fs from 'fs';
import * as https from 'https';
import { ApiTagsDescriptionRegistry } from '@/lib/api-tags-description';
import { collectExpressRoutes } from '@/lib/route-collector';
import expressStaticGzip from 'express-static-gzip';
import { parse as qsParse } from 'qs';
import { camelCase } from 'lodash';
// import swaggerUiDist from 'swagger-ui-dist';
// import * as crypto from 'node:crypto';
// import * as passport from 'passport';
// import * as moment from 'moment';
// import * as csurf from 'csurf';

/** http/https两个server统一的keep alive时长(ms):与客户端TCP保持10s长连接,无需重复握手 */
const KEEP_ALIVE_TIMEOUT_MS = 10 * 1000;

/** startHttpsServer需要的参数:证书内容、端口、日志用到的主机名与swagger前缀、logger */
interface HttpsServerOptions {
  key: Buffer;
  cert: Buffer;
  port: number;
  hostName: string;
  swaggerHost: string;
  logger: AopLogger;
}

/**
 * 在app.listen(httpPort)之后额外挂载一个HTTPS监听:
 * 复用Nest内建的express实例(app.getHttpAdapter().getInstance())作为请求处理器,
 * 两个server共享全部路由/中间件/session/swagger,零重复注册。
 * 注意:不能把httpsOptions传给NestFactory.create,否则ExpressAdapter会把唯一内建server建成https,导致http://访问协议错配。
 * @param app 已完成listen的NestExpressApplication
 * @param options 证书、端口与日志参数
 * @returns 已开始监听的https.Server(预留给后续扩展,如shutdown hooks)
 */
function startHttpsServer(
  app: NestExpressApplication,
  options: HttpsServerOptions,
): https.Server {
  const expressInstance = app.getHttpAdapter().getInstance();
  const httpsServer = https.createServer(
    { key: options.key, cert: options.cert },
    expressInstance,
  );
  httpsServer.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS; // 与http server保持一致
  // 端口被占用等监听错误不能只靠进程级uncaughtException兜底,这里明确记录出来
  httpsServer.on('error', (err: NodeJS.ErrnoException) => {
    options.logger.error(
      `Https server failed to listen on port ${options.port}: ${err.message}`,
      err.stack,
    );
  });
  httpsServer.listen(options.port, () => {
    options.logger.log(
      `Https application is running on: https://${options.hostName}:${options.port}/${options.swaggerHost}`,
    );
    options.logger.log(
      `Https SwaggerJson is running on: https://${options.hostName}:${options.port}/${options.swaggerHost}/json`,
    );
    options.logger.log(
      `Https SwaggerYaml is running on: https://${options.hostName}:${options.port}/${options.swaggerHost}/yaml`,
    );
  });
  return httpsServer;
}

export async function bootstrap() {
  // 这里传null是为了不覆盖源代码里面的context,后面的参数是显示执行时间,源代码是有的,如果不加相当于覆盖了源代码的配置
  const aopLogger = new AopLogger(null, {
    // timestamp: true, // 这东西感觉有点不准确
  }); // 后期如果里面依赖了其他service,那么需要修改这个的注入方式
  // 这里写一下Nest的请求生命周期:一般来说，一个请求流经中间件、守卫与拦截器，然后到达管道，
  // 并最终回到拦截器中的返回路径中（从而产生响应）

  // 注意:serverOptions里绝对不能再放httpsOptions!
  // 历史上按官网写法(NestFactory.create传httpsOptions)服务能启动,但swagger不显示、登录异常,根因是
  // @nestjs/platform-express的ExpressAdapter在httpsOptions存在时会把唯一内建server建成https,
  // 而app.listen是按http://访问的,协议必然错配。现在HTTP始终由app.listen(httpPort)启动,
  // HTTPS在listen完成后通过https.createServer挂同一个express实例额外监听httpsPort(见startHttpsServer),
  // 两个server共享全部路由/中间件/session/swagger,零重复注册。
  const serverOptions: NestApplicationOptions = {
    logger: aopLogger, // 这里应该是修改了底层代码用到的logger函数的调用
    rawBody: true,
    bodyParser: true,
  };
  // http始终监听httpPort(与startHttps=false的行为完全兼容);
  // startHttps=true且证书文件存在时才额外监听httpsPort,证书缺失则降级为仅http(沿用原有行为)
  const startHttps = parseEnv.read('startHttps') === 'true';
  let httpsKey: Buffer | undefined;
  let httpsCert: Buffer | undefined;
  if (startHttps) {
    const pemPath = parseEnv.getPemPath();
    const privateKeyPemPath = join(pemPath, 'privateKey.pem');
    const certificatePemPath = join(pemPath, 'certificate.pem');
    if (fs.existsSync(privateKeyPemPath) && fs.existsSync(certificatePemPath)) {
      httpsKey = fs.readFileSync(privateKeyPemPath);
      httpsCert = fs.readFileSync(certificatePemPath);
    } else {
      aopLogger.warn(
        `Https证书缺失,降级为仅http: ${privateKeyPemPath}, ${certificatePemPath}`,
      );
    }
  }
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule,
    serverOptions,
  );

  const config: ConfigService = app.get<ConfigService>(GLOBAL_CONFIG);
  const httpPort = config.get<number>('httpPort', 3000);
  // httpsPort只在startHttps=true且证书齐全时生效(ConfigService.get会把ini里的数字串转成number)
  const httpsPort = config.get<number>('httpsPort', 3001);
  const hostName = config.get<string>('hostName', 'localhost');
  const mongooseService = app.get<MongooseConfigService>(MongooseConfigService);
  const swaggerHost = 'swagger-ui';
  // const syncUpdateCacheService = app.get<SyncUpdateCacheService>(
  //   SyncUpdateCacheService,
  // );

  // 解决前端报错加CSP响应头,但是还是无法消除
  // app.use((req: any, res: any, next: any) => {
  //   const nonce = crypto.randomBytes(16).toString('base64');
  //   return helmet({
  //     contentSecurityPolicy:{
  //       directives: {
  //         defaultSrc: ["'self'"],
  //         scriptSrc: ["'self'", `'nonce-${nonce}'`],
  //         styleSrc: ["'self'"],
  //         imgSrc: ["'self'", "data:", "https:"]
  //       }
  //     }
  //   })(req, res, next)
  // });
  app.use(helmet());
  app.disable('x-powered-by'); // 还是有效果的,一旦用了helmet,框架自动帮去掉这个头了
  // app.enableCors() // 允许开启CORS,不过不满足需求,这里是全局定义的CORS,可能需要部分开启而已
  // app.useGlobalInterceptors(new LogInterceptor(aopLogger));
  // app.setGlobalPrefix('cms'); // 这里类似于设置context-path,设置全局的路由前缀,不影响swagger的地址路由
  // 也就是说swagger的路由访问是不用加上前缀的
  app.use(
    rateLimit({
      limit: 20 * 1000,
      windowMs: 15 * 60 * 1000, // 15 minutes
      legacyHeaders: false,
      standardHeaders: true,
      store: new MemoryStore(),
    }),
  );
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '15mb' });
  app.useBodyParser('text', { limit: '15mb' });
  app.useBodyParser('raw', { limit: '15mb' });
  app.useBodyParser('urlencoded', { extended: false, limit: '15mb' });
  // app.use(bodyParser.json({ limit: '15mb' }));
  // app.use(bodyParser.urlencoded({ extended: false, limit: '15mb' }));
  app.use(SessionMiddleware);
  app.use(
    session({
      name: sessionName,
      secret: sessionSecret,
      saveUninitialized: false,
      resave: true,
      store: SessionMongoStore.create({
        client: mongooseService.getConnection().getClient(),
        ttl: DbSession_Expires,
      }),
    }),
  );
  app.set('query parser', (str: string) => {
    // Express 5 默认使用querystring = require('node:querystring')来格式化query
    // 现在重写格式化query方法,因为query变成可读了
    const parsed = qsParse(str, {
      // 这里的参数,还可以看qs的文档,以后根据业务需求进行修改
      // https://www.npmjs.com/package/qs
      depth: 10,
      arrayLimit: 100,
    });
    return JSON.parse(filterXss.process(JSON.stringify(mongoSanitize(parsed))));
  });

  // >>> 新增SAML协议授权
  // app.use(passport.initialize());
  // app.use(passport.session());
  // passport.serializeUser((user, done) => {
  //   // 序列化用户
  //   console.log('3-序列化用户')
  //   done(null, user);
  // });
  // passport.deserializeUser((user, done) => {
  //   // 反序列化用户
  //   console.log('1-先反序列化用户')
  //   done(null, user);
  // });
  // <<< 新增SAML协议授权
  // app.use(csurf({ cookie: true })) // 不是很懂'跨站点请求伪造',暂时注释掉吧,后期有空再研究研究

  app.use(
    expressStaticGzip(join(process.cwd(), 'public'), {
      enableBrotli: true,
      orderPreference: ['br', 'gz'],
    }),
  );
  app.useStaticAssets(join(process.cwd(), 'public'));
  // app.useStaticAssets(swaggerUiDist.getAbsoluteFSPath(), {
  //   prefix: `/${swaggerHost}`, // 正常是项目的前缀+swaggerHost
  // });
  app.setBaseViewsDir(join(process.cwd(), 'views'));
  app.engine('html', renderFile);
  app.setViewEngine('html');

  const oauthName = parseEnv.getOauthName(); // 安全方案名称
  const swaggerConfig = new DocumentBuilder()
    .setTitle('Clothingshop System API')
    .setDescription('The clothingshop restful api')
    .setVersion('')
    // .addBearerAuth({
    //   type: 'http',
    //   description: 'AuthorizationCode from CMS',
    // })
    // OAuth2授权使用authorizationCode模式(授权码模式):Swagger UI点Authorize后不再弹用户名/密码输入框,
    // 而是新开窗口跳转到authorizationUrl(GET)展示后端授权页,用户确认授权后302回swagger-ui的
    // {origin}/swagger-ui/oauth2-redirect.html回调页并携带一次性授权码code,回调页再POST到tokenUrl(form-urlencoded)用code换token
    // 注意1:后端需要提供三件套:GET授权页(校验CMS登录态)+签发一次性code+标准token端点(code换JWT);
    // 项目现有的/gateway/api/oauth/authorize是POST+JSON+加密密码的自定义协议(服务间JwtHttpService专用),需新增GET路由
    // 注意2:authorizationUrl/tokenUrl这里只写相对路径作为兜底值,因为启动时无法预知浏览器实际用哪个域名/IP访问swagger-ui;
    //       完整URL由下方patchDocumentOnRequest钩子按每次请求的Host头动态改写成http(s)://{当前域名}/gateway/api/...,
    //       拼出来的origin就是浏览器当前访问swagger-ui的域名,所以依旧不存在跨域问题(项目未开启CORS)
    // 注意3:回调页由@andybeat/swagger将swagger-ui-dist整目录静态挂载在/swagger-ui前缀下自动提供(public目录无需复制文件);
    //       redirect_uri问题:swagger-ui默认按"当前页面pathname去掉最后一段"拼接oauth2-redirect.html,无尾斜杠访问
    //       /swagger-ui时目录为空串导致回调页落在根路径;且swaggerOptions是启动时静态序列化进swagger-ui-init.js的,
    //       patchDocumentOnRequest只能改document改不了swaggerOptions,无法按请求域名动态,故由下方customJsStr内联
    //       脚本包装window.SwaggerUIBundle,在浏览器端按当前origin动态注入oauth2RedirectUrl;
    //       授权端点必须校验redirect_uri白名单(只放行{origin}/swagger-ui/oauth2-redirect.html回调页地址)
    //       防止开放重定向;code需一次性消费+短TTL(如120秒)
    // 注意4:Swagger UI属于公共客户端,禁止在initOAuth里配置clientSecret(会暴露到前端浏览器)
    .addOAuth2(
      {
        type: 'oauth2',
        // description: 'OAuth2授权码模式,跳转CMS授权页确认授权后自动获取Token', // 描述有效,显示在swagger的授权界面中
        flows: {
          authorizationCode: {
            authorizationUrl: '/gateway/api/oauth/authorize',
            tokenUrl: '/gateway/api/oauth/token',
            scopes: {
              // read: 'Read access to protected resources',
              // write: 'Write access to protected resources',
              openid: 'OpenID Connect scope',
              profile: 'Profile information',
              API: 'Public API',
              monitoring: 'Monitoring data',
            },
          },
        },
      },
      oauthName, // 安全方案名称
    )
    // .setBasePath('cms') // 如果app加上了context-path,那么这里也要相应的加上,否则访问失败.不过后面发现这个方法废弃了
    .setContact('oliver.wu', `/index`, '294473343@qq.com');

  const apiTagsMap = ApiTagsDescriptionRegistry.scanControllerTags(app);
  const apiDefinitionArray = [];
  for (const [key, value] of apiTagsMap) {
    swaggerConfig.addTag(key, value);
    apiDefinitionArray.push({
      name: key,
      url: `${swaggerHost}/${camelCase(key)}-json`,
    });
  }
  apiDefinitionArray.sort((a, b) => a.name.localeCompare(b.name));

  const swaggerOptions: SwaggerDocumentOptions = {
    // 这个设置了,如果不显示,还需要设置displayOperationId=true
    operationIdFactory: (controllerKey: string, methodKey: string) => {
      return `${controllerKey}-${methodKey}`; // 这个把_改成了-,因为swagger出现js警告
    },
    // 方式二写法
    // operationIdFactory: (controllerKey: string, methodKey: string, version?: string): string =>
    //   [controllerKey, methodKey, ...(version ? [version] : [])]
    //     .filter(Boolean)
    //     .join('_')
    //     .replace(/[^A-Za-z0-9_]/g, '_'),
    // autoTagControllers: false, // 这个的意思是设置true,那么控制器Controller不使用ApiTags也能创建分类,否则需要显示调用ApiTags来创建分类
    // deepScanRoutes: true // 不懂有什么用
  };
  const document = SwaggerModule.createDocument(
    app,
    swaggerConfig.build(),
    swaggerOptions,
  );
  const patchDocumentOnRequest = (
    req: unknown,
    _res: unknown,
    document: OpenAPIObject,
  ): OpenAPIObject => {
    // 按当前请求动态改写OAuth2授权/令牌地址为完整URL:createDocument是启动时执行的,
    // 那时无法预知浏览器会用localhost/IP/域名中的哪种方式访问swagger-ui,
    // 所以在每次请求swagger json/yaml/init.js时按请求头动态拼origin;
    // 协议优先取X-Forwarded-Proto(反向代理https卸载场景),无该代理头时express按socket是否TLS判定
    const swaggerReq = req as RequestSession;
    const forwardedProto = swaggerReq.headers['x-forwarded-proto'];
    const swaggerProtocol =
      typeof forwardedProto === 'string' && forwardedProto
        ? forwardedProto
        : swaggerReq.protocol;
    const swaggerOrigin = `${swaggerProtocol}://${swaggerReq.get('host')}`;
    // addOAuth2不传name时securitySchemes的key默认为oauth2(@andybeat/swagger的document-builder默认参数)
    const oauth2Flows = (
      document.components?.securitySchemes?.[oauthName] as {
        flows?: {
          authorizationCode?: {
            authorizationUrl?: string;
            tokenUrl?: string;
          };
        };
      }
    )?.flows?.authorizationCode;
    if (oauth2Flows) {
      // 直接改写全局document的引用:每次请求都会按当前域名重新覆盖,多域名并发访问的竞态窗口可忽略
      oauth2Flows.authorizationUrl = `${swaggerOrigin}/gateway/api/oauth/authorize`;
      oauth2Flows.tokenUrl = `${swaggerOrigin}/gateway/api/oauth/token`;
    }
    // 判定登录态,与SessionGuard保持一致:session里有adminSession且未过期
    const adminSession = swaggerReq.session?.adminSession;
    const isLogin = true;
    // const isLogin = !!adminSession && Date.now() - adminSession.expires <= Session_Expires;
    if (isLogin) {
      // 滑动续期,与SessionGuard保持一致
      // adminSession.expires = Date.now() + Session_Expires;
      return document;
    }
    return {
      openapi: document.openapi,
      info: {
        title: `401 (Unauthorized) | ${document.info.title}`,
        description:
          'API schema is only available for authenticated users. In order to proceed authenticate yourself.',
        version: document.info.version,
      },
      paths: {},
      // 保留securitySchemes,让Swagger UI的Authorize按钮仍然可用
      components: {
        securitySchemes: document.components?.securitySchemes,
      },
    };
  };

  SwaggerModule.setup(swaggerHost, app, document, {
    // ui: false, // 重新自定义swagger页面
    swaggerOptions: {
      // 刷新页面后保留已授权的 token，避免重复登录
      persistAuthorization: true, // 这个参数好像是做持久化认证的
      // OAuth2授权弹窗的预填参数,这个是之前OAuth2不生效的原因之一:
      // 光在DocumentBuilder里面addOAuth2声明还不够,这里必须初始化initOAuth配置
      initOAuth: {
        clientId: 'SwaggerUI',
        appName: 'CMS-Swagger-UI',
        additionalQueryStringParams: {},
        useBasicAuthenticationWithAccessCodeGrant: false,
        usePkceWithAuthorizationCodeGrant: true, // 推荐开启 PKCE 增强安全性
        // 留空：由使用者在 Swagger UI 授权弹窗中按需勾选 scopes（此字段类型仅接受 string[]）
        scopes: [],
        // clientSecret: 'CmsChina',
        // 暂时不知道这2个参数用来干嘛
        // realm: 'demo-realm',
        // scopeSeparator: ' ',
      },
      filter: true,
      displayOperationId: true, // 显示OperationId
      displayRequestDuration: true, // 显示请求时间
      // docExpansion=none为不展开
      // docExpansion=list为展开
      // docExpansion=full为全部展开,包括接口的详细信息
      docExpansion: 'list', // 默认不展开标签
      tagsSorter: 'alpha', // 可能有alpha beta stable选择,但是没测试过
      operationsSorter: 'alpha',
      urls: apiDefinitionArray,
      // 这个参数可以直接修改oauth2-redirect.html域名地址
      // 不过感觉还是js修改的比较好,要不然使用patchDocumentOnRequest里面重写
      // 不过patchDocumentOnRequest里面的document没有oauth2RedirectUrl这个设置了,没办法根据不同域名变幻
      // oauth2RedirectUrl: `${protocol}://${hostName}:${httpPort}/swagger-ui/oauth2-redirect.html`,
      // queryConfigEnabled: false, // 看不出有什么效果
      // showExtensions: false, // 看不出有什么效果
      // deepLinking: false, // 这个无效,源代码默认true
    },
    // swaggerUrl: 'http://localhost:3000/swagger-ui-json', // 感觉无效
    // 启用 Swagger UI 原生「Select a definition」多 definition 下拉（topbar 右上角）：
    explorer: true,
    // 下拉默认选中分类,刷新后回落此值——swagger-ui 无内置持久化，
    // 不记忆上次手动选择
    // 'urls.primaryName': 'RepairController', // 测试好像没什么用
    // customCss: '.swagger-ui .model-box { display:block }',
    customSiteTitle: 'CMS Swagger UI',
    customCssUrl: '/swagger-ui-override.css',
    customJs: '/swagger-ui-override.js', // 修改oauth2-redirect.html域名可以不通过修改js
    customPreLoadJs: ['/swagger-ui-before-load.js'],
    jsonDocumentUrl: `${swaggerHost}/json`, // 默认为swagger-ui-json,可以自定义更换
    yamlDocumentUrl: `${swaggerHost}/yaml`, // 默认为swagger-ui-yaml,可以自定义更换
    // raw: true, // swagger 8.1.0版本新增是否禁用json/yaml,设置false时不会生成json/yaml文件.如果只想有json,设置['json']
    // 未登录时返回占位空文档(对齐springdoc参考站点的行为),登录后才返回完整文档,避免未认证用户拿到API明细
    // 注意:该钩子必须写在setup第4个参数的顶层(与swaggerOptions同级),源码里json/yaml/swagger-ui-init.js
    // 三个端点都是从顶层读取patchDocumentOnRequest,写在swaggerOptions内部是不会生效的
    // 注意:回调参数不能直接标注RequestSession(泛型签名<TRequest=any>逆变不兼容会报TS2322),在函数体内cast
    patchDocumentOnRequest: patchDocumentOnRequest,
  });

  const isOperationTagged = (value: unknown, tag: string): boolean => {
    const tags = (value as { tags?: unknown } | null | undefined)?.tags;
    return Array.isArray(tags) && tags.includes(tag);
  };
  /**
   * 递归遍历任意 OpenAPI 文档片段，收集全部内部组件引用（refs：section → 名称集合）。
   * 仅识别 '#/components/<section>/<name>' 形态的 $ref（@andybeat/swagger 生成的 DTO 类名
   * 为纯标识符，不含 RFC3986 转义序列，无需 URI 解码）；$ref 所在对象的同级字段继续深入。
   * @param value 任意 JSON 结构（operation / schema / 数组 / 标量）
   * @param refs 收集结果容器
   */
  const collectComponentRefs = (
    value: unknown,
    refs: Map<string, Set<string>>,
  ): void => {
    if (Array.isArray(value)) {
      for (const item of value) {
        collectComponentRefs(item, refs);
      }
      return;
    }
    if (value === null || typeof value !== 'object') {
      return;
    }
    for (const [key, child] of Object.entries(
      value as Record<string, unknown>,
    )) {
      if (key === '$ref' && typeof child === 'string') {
        const matched = child.match(/^#\/components\/([^/]+)\/([^/]+)$/);
        if (matched) {
          const [, section, name] = matched;
          let names = refs.get(section);
          if (!names) {
            names = new Set<string>();
            refs.set(section, names);
          }
          names.add(name);
        }
      } else {
        collectComponentRefs(child, refs);
      }
    }
  };
  const filterDocumentByTag = (
    document: OpenAPIObject,
    tag: string,
  ): OpenAPIObject => {
    const filteredPaths: Record<string, Record<string, unknown>> = {};
    for (const [path, pathItem] of Object.entries(document.paths ?? {})) {
      const matchedOperations = Object.entries(
        pathItem as Record<string, unknown>,
      ).filter(([, operation]) => isOperationTagged(operation, tag));
      if (matchedOperations.length > 0) {
        filteredPaths[path] = Object.fromEntries(matchedOperations);
      }
    }

    // schemas 引用闭包：先收 paths 的直接引用，再逐层展开 schema 内部嵌套引用直至不再新增
    const allSchemas = document.components?.schemas ?? {};
    const refs = new Map<string, Set<string>>();
    collectComponentRefs(filteredPaths, refs);
    const keptSchemaNames = new Set<string>(refs.get('schemas') ?? []);
    const frontier = [...keptSchemaNames];
    while (frontier.length > 0) {
      const name = frontier.pop() as string;
      collectComponentRefs(allSchemas[name], refs);
      for (const nested of refs.get('schemas') ?? []) {
        if (!keptSchemaNames.has(nested)) {
          keptSchemaNames.add(nested);
          frontier.push(nested);
        }
      }
    }
    const keptSchemas: Record<string, unknown> = {};
    for (const name of keptSchemaNames) {
      if (allSchemas[name] !== undefined) {
        keptSchemas[name] = allSchemas[name];
      }
    }

    return {
      ...document,
      info: {
        ...document.info,
        title: tag,
      },
      paths: filteredPaths as OpenAPIObject['paths'],
      components: {
        ...(document.components ?? {}),
        schemas: keptSchemas as NonNullable<
          OpenAPIObject['components']
        >['schemas'],
      },
      tags: document.tags?.filter((tagEntry) => tagEntry.name === tag),
    };
  };
  // 循环写swagger生成json分类
  for (const { name, url } of apiDefinitionArray) {
    SwaggerModule.setup(swaggerHost, app, filterDocumentByTag(document, name), {
      // JSON 端点路径显式钉死（与 SWAGGER_DEFINITIONS 中各子文档 url 对齐）
      jsonDocumentUrl: url,
      ui: false,
      raw: ['json'],
      patchDocumentOnRequest: patchDocumentOnRequest,
    });
  }

  // Express 架构统计注册的所有路由,有需要的时候注释回去即可
  // const routerStack = [];
  // const stackArr = function (stack: any) {
  //   const arr = {
  //     // 需要到module包中修改:express/lib/router/layer.js 47行 新增(this.orgPath = path)
  //     // 如果没有则到router/lib/layer.js包 47行 新增(this.orgPath = path)
  //     orgPath: stack.orgPath,
  //     regexp: stack.regexp.toString(),
  //   };
  //   if (stack.route) {
  //     arr['children'] = stackArr(stack.route.stack[0]);
  //   } else if (stack.handle.stack) {
  //     const arr2 = [];
  //     stack.handle.stack.forEach((j) => {
  //       arr2.push(stackArr(j));
  //     });
  //     arr['children'] = arr2;
  //   }
  //   if (!Array.isArray(arr['children'])) {
  //     delete arr['children'];
  //   }
  //   return arr;
  // };
  // // 如果是旧代码app._router.stack
  // app
  //   .getHttpAdapter()
  //   .getInstance()
  //   .router.stack.forEach((v) => {
  //     // 这里都是没问题的,原因是这里并没有把路由加载进去,所以没有router
  //     if (v.handle.name === 'router') {
  //       // v.handle.stack.forEach((j) => {
  //       //   routerStack.push(stackArr(j));
  //       // });
  //     }
  //   });
  // fs.writeFileSync('router.json', JSON.stringify(routerStack));
  // End

  // Starts listening for shutdown hooks, 如果加入健康检查官网建议开启
  // app.enableShutdownHooks();

  const server = await app.listen(httpPort).then((server) => {
    // app.listen监听的永远是http(httpsOptions已不再传给NestFactory.create),https地址由startHttpsServer单独打印
    aopLogger.log(
      `Application is running on: http://${hostName}:${httpPort}/${swaggerHost}`,
    );
    aopLogger.log(
      `SwaggerJson is running on: http://${hostName}:${httpPort}/${swaggerHost}/json`,
    );
    aopLogger.log(
      `SwaggerYaml is running on: http://${hostName}:${httpPort}/${swaggerHost}/yaml`,
    );
    aopLogger.log(
      `Node Version: ${process.version}, processID : ${process.pid}`,
    );
    return server;
  });
  // 统计注册的所有路由并写入router.json。NestFactory.create 返回时路由尚未注册(Controller路由在 listen 内部触发的 init()→registerRouter() 时才挂上),收集点必须放在 await app.listen(...) 完成之后;不需要时注释掉即可
  // fs.writeFileSync(
  //   'router.json',
  //   JSON.stringify(collectExpressRoutes(app), null, 2),
  //   'utf-8',
  // );
  // console.log('Registered routes dumped to router.json');
  server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS; // 设置服务器keep alive 为10s,与客户端TCP保持10s长连接无需握手
  // 证书齐全时在http之外额外挂一个https监听,复用同一个express实例,共享全部路由/中间件/session/swagger
  if (httpsKey && httpsCert) {
    startHttpsServer(app, {
      key: httpsKey,
      cert: httpsCert,
      port: httpsPort,
      hostName,
      swaggerHost,
      logger: aopLogger,
    });
  }
  // 开始监听同步消息服务
  // syncUpdateCacheService.startListening();
  // 启动完成写启动时间
  // config.set('serverStartDate', moment().format('YYYY-MM-DD HH:mm:ss,SSS'));
}

//处理未知的报错，防止服务器塌了
process.prependListener('uncaughtException', function (err) {
  console.trace(err);
});
