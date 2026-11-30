import { z } from 'zod';

export const doctorId = z.string().regex(/^[A-Za-z0-9_-]{2,64}$/);
export const clinicId = z.string().regex(/^[A-Za-z0-9_-]{2,64}$/);
export const tokenId = z.string().regex(/^[a-f0-9]{24}$/);
export const tokenNumber = z.coerce.number().int().min(1).max(9999);
export const patientName = z.string().trim().min(1).max(80).regex(/^[^\u0000-\u001F<>]+$/);
export const phoneNumber = z.string().trim().regex(/^[+0-9 ()-]{7,20}$/).or(z.literal(''));

export const stateParams = z.object({ doctorId });

export const bookBody = z.object({
  doctorId,
  patientName,
  phoneNumber: phoneNumber.optional(),
  clinicId: clinicId.optional(),
  isEmergency: z.boolean().optional(),
});

export const checkinBody = z.object({
  doctorId,
  tokenNumber: tokenNumber.optional(),
  tokenId: tokenId.optional(),
}).refine((value) => value.tokenNumber !== undefined || value.tokenId !== undefined, {
  message: 'tokenNumber or tokenId is required',
});

export const doctorBody = z.object({ doctorId });

export const skipBody = z.object({
  doctorId,
  tokenNumber: tokenNumber.optional(),
});

export const emergencyBody = z.object({
  doctorId,
  patientName,
  phoneNumber: phoneNumber.optional(),
});
