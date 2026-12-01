/**
 * 适配层：后端 DTO → 前端领域模型。
 *
 * 接真实后端时【只改这个文件】：按实际字段名与枚举值调整。
 * 组件与 types.ts 完全不动。
 */
import type { User } from './types';

/**
 * 后端真实返回结构。
 * 首次对接时，用真实接口的响应体替换这里的字段。
 */
export interface UserDTO {
  user_id: string;
  user_name: string;
  email_address: string;
  avatar: string | null;
  plan_type: number; // 1=free, 2=pro
}

function toPlan(t: number): User['plan'] {
  return t === 2 ? 'pro' : 'free';
}

export function toUser(dto: UserDTO): User {
  return {
    id: dto.user_id,
    name: dto.user_name,
    email: dto.email_address,
    avatarUrl: dto.avatar,
    plan: toPlan(dto.plan_type),
  };
}

/** 列表响应适配 */
export interface PagedDTO<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export function toPagedUser(dto: PagedDTO<UserDTO>) {
  return {
    items: dto.items.map(toUser),
    total: dto.total,
    page: dto.page,
    pageSize: dto.page_size,
  };
}

/** 反方向：前端 → 后端（提交表单时用） */
export function toUserDTO(u: Partial<User>): Partial<UserDTO> {
  const out: Partial<UserDTO> = {};
  if (u.id !== undefined) out.user_id = u.id;
  if (u.name !== undefined) out.user_name = u.name;
  if (u.email !== undefined) out.email_address = u.email;
  if (u.avatarUrl !== undefined) out.avatar = u.avatarUrl;
  if (u.plan !== undefined) out.plan_type = u.plan === 'pro' ? 2 : 1;
  return out;
}
