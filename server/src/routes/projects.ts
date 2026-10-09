import { Router } from 'express';
import { z } from 'zod';
import { createProject, directory, listClientOrganizations, listProjectsForUser, PROJECT_STATUSES } from '../domain/projects.js';
import { ROLES } from '../domain/permissions.js';
import { forbidden } from '../lib/errors.js';
import { id, optionalDate, optionalText, parse, text } from '../lib/validation.js';

export const projectsRouter = Router();

projectsRouter.get('/', async (req, res) => {
  res.json({
    projects: await listProjectsForUser(req.user!.id),
    canCreate: req.user!.orgRole === 'provider_manager',
  });
});

projectsRouter.get('/new/options', async (req, res) => {
  if (req.user!.orgRole !== 'provider_manager') throw forbidden('Only project managers can create project workspaces.');
  const clientOrgId = req.query.clientOrgId ? parse(id, req.query.clientOrgId) : null;
  res.json({
    clientOrganizations: await listClientOrganizations(),
    people: await directory(req.user!.organizationId, clientOrgId),
  });
});

const createSchema = z.object({
  name: text('Project name', 200),
  description: optionalText(2000),
  clientOrgId: z.coerce.number({ error: 'Select a client organization.' }).int().positive('Select a client organization.'),
  status: z.enum(PROJECT_STATUSES).default('planning'),
  startDate: optionalDate('Start date'),
  goLiveDate: optionalDate('Go-live date'),
  members: z.array(z.object({ userId: id, role: z.enum(ROLES) })).default([]),
});

projectsRouter.post('/', async (req, res) => {
  const input = parse(createSchema, req.body);
  res.status(201).json(await createProject(req.user!, input));
});
