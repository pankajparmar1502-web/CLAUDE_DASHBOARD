/**
 * A small hand-written view of the service-role client for the ingestion code.
 *
 * The generated Supabase types describe 38 tables through a chain of
 * conditional types that the installed client version cannot always resolve,
 * and when it fails every insert argument collapses to `never`. Rather than
 * sprinkle casts through the pipeline, the client is narrowed once here to the
 * handful of operations ingestion actually performs, so call sites keep real
 * argument checking on the rows they build.
 */
import { createAdminClient } from "./supabase/admin";

export type Row = Record<string, unknown>;
type Err = { message: string } | null;
type Res<T> = Promise<{ data: T; error: Err }>;

type Filter<T> = {
  eq: (col: string, val: unknown) => Filter<T>;
  neq: (col: string, val: unknown) => Filter<T>;
  in: (col: string, vals: readonly unknown[]) => Filter<T>;
  not: (col: string, op: string, val: unknown) => Filter<T>;
  is: (col: string, val: unknown) => Filter<T>;
  gte: (col: string, val: unknown) => Filter<T>;
  lte: (col: string, val: unknown) => Filter<T>;
  like: (col: string, val: string) => Filter<T>;
  order: (col: string, opts?: { ascending?: boolean }) => Filter<T>;
  range: (from: number, to: number) => Filter<T>;
  limit: (n: number) => Filter<T>;
  single: <R = T extends (infer E)[] ? E : T>() => Res<R>;
  maybeSingle: <R = T extends (infer E)[] ? E : T>() => Res<R | null>;
  select: <R = T>(cols?: string) => Filter<R>;
  then: Res<T>["then"];
};

export type Db = {
  from: (table: string) => {
    select: <T = Row[]>(cols?: string) => Filter<T>;
    insert: <T = Row[]>(rows: Row | Row[]) => Filter<T>;
    upsert: <T = Row[]>(rows: Row | Row[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }) => Filter<T>;
    update: <T = Row[]>(patch: Row) => Filter<T>;
    delete: <T = Row[]>() => Filter<T>;
  };
  rpc: <T = unknown>(fn: string, args?: Row) => Res<T>;
};

export const db = (): Db => createAdminClient() as unknown as Db;
