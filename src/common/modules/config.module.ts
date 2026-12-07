import { DynamicModule, Module, Provider } from '@nestjs/common';
import { DotenvExpandOptions, expand } from 'dotenv-expand';
import { join } from 'path';
import * as fs from 'fs';
import * as dotenv from 'dotenv';
import { isPlainObject } from 'lodash';
import { ConfigServiceOptions } from '../config/config.interface';
import { ConfigService } from '../config/config.service';
import {
  CONFIG_OPTIONS,
  CONFIG_ENV_TOKEN,
  CONFIG_SECRET,
} from '../config/config.constants';
import { Utils } from '../utils';
import parseEnv from '@/lib/parseEnv';

@Module({
  imports: [],
  providers: [],
  exports: [],
})
export class ConfigModule {
  static register(options: ConfigServiceOptions = {}): DynamicModule {
    /**
     * 因为这里如果加载env的配置,需要在实例化ConfigService前就得读取文件了,否则不能生效
     */
    if (Utils.isEmpty(options.envFilePath)) {
      options.ignoreEnvFile = true;
    }
    const envConfig = options.ignoreEnvFile ? {} : this.loadEnvFile(options);
    const secretConfig = this.loadSecretFile();
    this.assignVariablesToProcess(envConfig);
    const isToken = !Utils.isEmpty(options.token);
    // Nestjs中, useClass 注册一个 provider 就会实例化一次对象
    // 这里只实例化 1 次 ConfigService: 类 token 注册唯一实例, 自定义 token(GLOBAL_CONFIG 等)用 useExisting 做别名, 共用同一实例
    const providers = [
      // 唯一一次实例化
      {
        provide: ConfigService,
        useClass: ConfigService,
      },
    ] as Provider[];
    if (isToken) {
      providers.push({
        // token 只是别名, 复用上面的实例, 不再 new 第二次
        // 不同 iniPath 的场景: register 是动态模块, 各自模块内部各有一份实例, 互不影响
        provide: options.token,
        useExisting: ConfigService,
      });
    }
    const configProviderTokens = isToken ? [options.token] : [];
    return {
      module: ConfigModule,
      global: options.isGlobal,
      providers: [
        {
          provide: CONFIG_OPTIONS,
          useValue: options,
        },
        {
          provide: CONFIG_ENV_TOKEN,
          useValue: envConfig,
        },
        {
          provide: CONFIG_SECRET,
          useValue: secretConfig,
        },
        ...providers,
      ],
      exports: [ConfigService, CONFIG_SECRET, ...configProviderTokens], // 如果想外部使用secretConfig,就需要exports
    };
  }

  private static loadEnvFile(
    options: ConfigServiceOptions,
  ): Record<string, any> {
    const envFilePath = Utils.isEmpty(options.envFilePath)
      ? join(process.cwd(), '.env')
      : options.envFilePath;

    let config: Record<string, any> = {};
    if (fs.existsSync(envFilePath)) {
      config = Object.assign(
        dotenv.parse(fs.readFileSync(envFilePath)),
        config,
      );
      if (options.expandVariables) {
        const expandOptions: DotenvExpandOptions =
          typeof options.expandVariables === 'object'
            ? options.expandVariables
            : {};
        config = expand({ ...expandOptions, parsed: config }).parsed || config;
      }
    }
    return options.ignoreEnvVars
      ? config
      : {
          ...config,
          ...process.env,
        };
  }

  /**
   * @deprecated 已经不再使用这个对象
   */
  private static loadSecretFile(): Record<string, any> {
    const pemPath = parseEnv.getPemPath();
    const secretPath = join(pemPath, 'config.ini');
    let config: Record<string, any> = {};
    if (fs.existsSync(secretPath)) {
      // config = Object.assign(dotenv.parse(fs.readFileSync(secretPath)), config);
      config = parseEnv.getEnvIni();
    } else {
      // 如果pem目录不存在则创建一个目录
      // const pemDir = join(process.cwd(), '/pem');
      // if (!fs.existsSync(pemPath)) {
      //   fs.mkdirSync(pemPath);
      // }
      // fs.writeFileSync(secretPath, '');
    }
    return config;
  }

  private static assignVariablesToProcess(config: Record<string, any>) {
    if (!isPlainObject(config)) {
      return;
    }
    const keys = Object.keys(config).filter((key) => !(key in process.env));
    keys.forEach(
      (key) => (process.env[key] = (config as Record<string, any>)[key]),
    );
  }
}
