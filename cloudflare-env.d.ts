export {};

declare global {
  type SqlValue = string | number | null;

  interface D1Meta {
    changes: number;
    last_row_id: number;
  }

  interface D1Result<T = Record<string, unknown>> {
    success: boolean;
    results: T[];
    meta: D1Meta;
  }

  interface D1PreparedStatement {
    bind(...values: SqlValue[]): D1PreparedStatement;
    all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
    run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  }

  interface D1Database {
    prepare(query: string): D1PreparedStatement;
    batch<T = Record<string, unknown>>(
      statements: D1PreparedStatement[],
    ): Promise<D1Result<T>[]>;
  }

  interface Fetcher {
    fetch(request: Request): Promise<Response>;
  }

  interface ScheduledController {
    cron: string;
    scheduledTime: number;
  }

  interface CloudflareEnv {
    RESEND_API_KEY: string;
    RESEND_FROM_EMAIL: string;
  }
}
