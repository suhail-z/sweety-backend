import type { Request, Response } from 'express';
import type { createDoctorService } from './doctor.service';

export function createDoctorController(service: ReturnType<typeof createDoctorService>) {
  return {
    async list(req: Request, res: Response) {
      res.json(await service.list(req.query));
    },
    async detail(req: Request<{ patientId: string }>, res: Response) {
      res.json(await service.detail(req.params.patientId));
    },
  };
}
