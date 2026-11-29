import type { Request, Response } from 'express';
import type { createReadingsService } from './glucose-readings.service';

type ReadingRequest = Request<{ id: string }>;

export function createReadingsController(service: ReturnType<typeof createReadingsService>) {
  return {
    async create(req: Request, res: Response) {
      res.status(201).json(await service.create(req.user!.id, req.body, req.get('X-Client-Time-Zone')));
    },
    async list(req: Request, res: Response) {
      res.json(await service.list(req.user!.id, req.query));
    },
    async get(req: ReadingRequest, res: Response) {
      res.json(await service.get(req.user!.id, req.params.id));
    },
    async update(req: ReadingRequest, res: Response) {
      res.json(await service.update(req.user!.id, req.params.id, req.body, req.get('X-Client-Time-Zone')));
    },
    async remove(req: ReadingRequest, res: Response) {
      await service.remove(req.user!.id, req.params.id);
      res.status(204).end();
    },
  };
}
