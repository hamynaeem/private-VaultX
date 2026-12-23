declare module 'sql.js' {
  export interface Database {
    run(sql: string, params?: any[]): Database;
    prepare(sql: string): {
      bind(params?: any[]): boolean;
      step(): boolean;
      getAsObject(): Record<string, any>;
      free(): void;
    };
    export(): Uint8Array;
    close(): void;
  }

  export interface SqlJsStatic {
    Database: new (data?: Uint8Array) => Database;
  }

  export interface SqlJsConfig {
    locateFile?: (file: string, scriptDirectory?: string) => string;
    wasmBinary?: ArrayBuffer | Uint8Array;
    instantiateWasm?: (
      imports: WebAssembly.Imports,
      successCallback: (instance: WebAssembly.Instance, module?: WebAssembly.Module) => void,
    ) => WebAssembly.Exports;
  }

  export default function initSqlJs(config?: SqlJsConfig): Promise<SqlJsStatic>;
}
