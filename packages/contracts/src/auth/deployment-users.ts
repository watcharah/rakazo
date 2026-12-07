import { z } from "zod";

export const DeploymentUserCreate = z.strictObject({
  requestId: z.uuid(),
  name: z.string().trim().min(1).max(100),
  email: z
    .email()
    .max(254)
    .transform((email) => email.toLowerCase()),
  password: z.string().min(16).max(256),
});

export const DeploymentUserUpdate = z.strictObject({
  id: z.string().min(1).max(128),
  name: z.string().trim().min(1).max(100),
  email: z
    .email()
    .max(254)
    .transform((email) => email.toLowerCase()),
  password: z.string().min(16).max(256).optional(),
});

export const DeploymentUserDelete = z.strictObject({
  id: z.string().min(1).max(128),
  confirmation: z.string().max(254),
});

export interface DeploymentUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  active: boolean;
  managed: boolean;
  hasPassword: boolean;
  createdAt: string;
}

export interface DeploymentUserList {
  users: DeploymentUser[];
  total: number;
  page: number;
  pageSize: number;
  passwordAuth: boolean;
}
