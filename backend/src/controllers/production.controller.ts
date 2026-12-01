import { Request, Response } from 'express';
import { ProductionService } from '../services/production.service';
import { asyncHandler } from "../utils/asyncHandler";

const productionService = new ProductionService();

export class ProductionController {
    getFormatTypes = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
        const formatTypes = await productionService.getFormatTypes();
        return res.json(formatTypes);
    });

    getRightsDurations = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
        const rightsDurations = await productionService.getRightsDurations();
        return res.json(rightsDurations);
    });

    getWorkflowStages = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
        const stages = await productionService.getWorkflowStages();
        return res.json(stages);
    });

    getRequestTypes = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
        const requestTypes = await productionService.getRequestTypes();
        return res.json(requestTypes);
    });

    getInitialForm = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
        const form = await productionService.getInitialForm();
        if (!form) return res.status(404).json({ message: 'Formulario inicial no encontrado' });
        return res.json(form);
    });
}

export const getAllProductionRequests = asyncHandler(async (req: Request, res: Response): Promise<Response | void> => {
    const userId = req.user?.userId;
    const hasManagementPermission = req.user?.permissions?.includes('production_management');
    const requests = await productionService.getAllProductionRequests(userId, hasManagementPermission, req.query.view as string | undefined);
    return res.status(200).json(requests);
});

export const getProducts = asyncHandler(async (req: Request, res: Response): Promise<Response | void> => {
    const products = await productionService.getProducts();
    return res.status(200).json(products);
});

export const getProductionRequestById = asyncHandler(async (req: Request, res: Response): Promise<Response | void> => {
    const { id } = req.params;
    const request = await productionService.getProductionRequestById(parseInt(id));
    return res.status(200).json(request);
});

export const createProductionRequest = asyncHandler(async (req: Request, res: Response): Promise<Response | void> => {
    const request = await productionService.createProductionRequest(req.body, req.user?.userId);
    return res.status(201).json(request);
});

export const updateProductionRequest = asyncHandler(async (req: Request, res: Response): Promise<Response | void> => {
    const { id } = req.params;
    const request = await productionService.updateProductionRequest(parseInt(id), req.body, req.user?.userId);
    return res.status(200).json(request);
});

export const updateProductionRequestPartial = asyncHandler(async (req: Request, res: Response): Promise<Response | void> => {
    const { id } = req.params;
    const request = await productionService.updateProductionRequestPartial(parseInt(id), req.body, req.user?.userId);
    return res.status(200).json(request);
});

export const moveProductionRequest = updateProductionRequestPartial;
export const updateStepGeneral = updateProductionRequestPartial;
export const updateStepCustomer = updateProductionRequestPartial;
export const updateStepCampaign = asyncHandler(async (req: Request, res: Response): Promise<Response | void> => {
    const { id } = req.params;
    const request = await productionService.updateStepCampaign(parseInt(id), req.body, req.user?.userId);
    return res.status(200).json(request);
});
export const updateStepAudience = updateProductionRequestPartial;
export const updateStepProduction = updateProductionRequestPartial;
export const updateMaterialData = updateProductionRequestPartial;

export const getFormFields = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const { id } = req.params;
    const includeInactive = req.query.includeInactive === 'true';
    const fields = await productionService.getFormFields(parseInt(id), includeInactive);
    return res.json(fields);
});

export const createSubmission = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const { formId, values, targetFormIds, submissions, targetTeamIds, targetTeams, closingConfig } = req.body;
    const requesterUserId = req.user?.userId;
    if (!requesterUserId) return res.status(401).json({ message: 'Usuario no autenticado' });
    const submission = await productionService.createSubmission(
        formId ? parseInt(formId) : 0,
        requesterUserId,
        values,
        targetFormIds,
        submissions,
        targetTeamIds,
        targetTeams,
        closingConfig
    );
    return res.status(201).json(submission);
});

export const getSubmissions = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const requesterUserId = req.user?.userId;
    if (!requesterUserId) return res.status(401).json({ message: 'Usuario no autenticado' });

    const userRole = (req.user?.role || '').toLowerCase();
    const isAdmin = userRole === 'admin' || userRole === 'administrador';
    const allUsers = isAdmin && (req.query.allUsers === 'true' || req.query.viewAll === 'true');

    const page = req.query.page ? parseInt(req.query.page as string) : undefined;
    const limit = req.query.limit ? parseInt(req.query.limit as string) : undefined;
    const search = req.query.search as string | undefined;
    let forms: string[] | undefined = undefined;
    if (req.query.forms) {
        if (Array.isArray(req.query.forms)) {
            forms = req.query.forms as string[];
        } else {
            forms = (req.query.forms as string).split(',').map(f => f.trim()).filter(Boolean);
        }
    }
    let status: string[] | undefined = undefined;
    if (req.query.status) {
        status = Array.isArray(req.query.status)
            ? req.query.status as string[]
            : (req.query.status as string).split(',').map(st => st.trim()).filter(Boolean);
    }
    const dateFrom = req.query.dateFrom as string | undefined;
    const dateTo = req.query.dateTo as string | undefined;
    const requester = req.query.requester as string | undefined;
    const excludePendingForUser = req.query.excludePending !== 'false';

    const submissions = await productionService.getSubmissions(requesterUserId, {
        page,
        limit,
        search,
        forms,
        status,
        dateFrom,
        dateTo,
        requester,
        excludePendingForUser,
        allUsers
    });
    return res.json(submissions);
});

export const getSubmissionDetails = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const { submissionId } = req.params;
    const viewerUserId = req.user?.userId;
    const result = await productionService.getSubmissionDetails(parseInt(submissionId), viewerUserId);
    return res.json(result);
});

export const adminGetForms = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const forms = await productionService.adminGetForms();
    return res.json(forms);
});

export const adminCreateForm = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const form = await productionService.adminCreateForm(req.body);
    return res.status(201).json(form);
});

export const adminUpdateForm = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const { id } = req.params;
    const form = await productionService.adminUpdateForm(parseInt(id), req.body);
    return res.json(form);
});

export const adminDeleteForm = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const { id } = req.params;
    const physicalDelete = req.query.physicalDelete === 'true';
    const form = await productionService.adminDeleteForm(parseInt(id), physicalDelete);
    return res.json(form);
});

export const adminSaveFields = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const { id } = req.params;
    const fields = await productionService.adminSaveFields(parseInt(id), req.body);
    return res.json(fields);
});

export const adminGetStages = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const { id } = req.params;
    const stages = await productionService.adminGetStages(parseInt(id));
    return res.json(stages);
});

export const adminSaveStages = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const { id } = req.params;
    const stages = await productionService.adminSaveStages(parseInt(id), req.body);
    return res.json(stages);
});

export const adminGetWorkflows = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const workflows = await productionService.adminGetWorkflows();
    return res.json(workflows);
});

export const adminCreateWorkflow = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const workflow = await productionService.adminCreateWorkflow(req.body);
    return res.status(201).json(workflow);
});

export const adminUpdateWorkflow = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const { id } = req.params;
    const workflow = await productionService.adminUpdateWorkflow(parseInt(id), req.body);
    return res.json(workflow);
});

export const adminDeleteWorkflow = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const { id } = req.params;
    const workflow = await productionService.adminDeleteWorkflow(parseInt(id));
    return res.json(workflow);
});

export const adminGetWorkflowStages = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const { id } = req.params;
    const stages = await productionService.adminGetWorkflowStages(parseInt(id));
    return res.json(stages);
});

export const adminSaveWorkflowStages = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const { id } = req.params;
    try {
        const stages = await productionService.adminSaveWorkflowStages(parseInt(id), req.body);
        return res.json(stages);
    } catch (error: any) {
        console.error(`❌ Error al guardar etapas del flujo ${id}:`, error);
        return res.status(500).json({
            success: false,
            message: 'Ocurrió un error al guardar las etapas del flujo de trabajo. Por favor contacte al administrador del sistema.',
            error: error?.message || String(error)
        });
    }
});

export const getPendingApprovals = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const userId = req.user?.userId;
    if (!userId) return res.status(401).json({ message: 'Usuario no autenticado' });

    const userRole = (req.user?.role || '').toLowerCase();
    const isAdmin = userRole === 'admin' || userRole === 'administrador';
    const allUsers = isAdmin && (req.query.allUsers === 'true' || req.query.viewAll === 'true');

    const page = req.query.page ? parseInt(req.query.page as string) : undefined;
    const limit = req.query.limit ? parseInt(req.query.limit as string) : undefined;
    const search = req.query.search as string | undefined;
    let forms: string[] | undefined = undefined;
    if (req.query.forms) {
        if (Array.isArray(req.query.forms)) {
            forms = req.query.forms as string[];
        } else {
            forms = (req.query.forms as string).split(',').map(f => f.trim()).filter(Boolean);
        }
    }
    let status: string[] | undefined = undefined;
    if (req.query.status) {
        status = Array.isArray(req.query.status)
            ? req.query.status as string[]
            : (req.query.status as string).split(',').map(st => st.trim()).filter(Boolean);
    }
    let priorities: string[] | undefined = undefined;
    const rawPriorityParam = req.query.priority ?? req.query.priorities;
    if (rawPriorityParam) {
        priorities = Array.isArray(rawPriorityParam)
            ? rawPriorityParam as string[]
            : (rawPriorityParam as string).split(',').map(p => p.trim()).filter(Boolean);
    }
    const dateFrom = req.query.dateFrom as string | undefined;
    const dateTo = req.query.dateTo as string | undefined;
    const requester = req.query.requester as string | undefined;

    const approvals = await productionService.getPendingApprovals(userId, {
        page,
        limit,
        search,
        forms,
        status,
        priorities,
        dateFrom,
        dateTo,
        requester,
        allUsers
    });
    return res.json(approvals);
});

export const setStagePriority = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const userId = req.user?.userId;
    if (!userId) return res.status(401).json({ message: 'Usuario no autenticado' });

    const stateId = parseInt(req.params.stateId, 10);
    if (isNaN(stateId)) {
        return res.status(400).json({ message: 'ID de etapa inválido' });
    }

    try {
        const result = await productionService.setStagePriority(stateId, userId, req.body?.priority ?? null);
        return res.json(result);
    } catch (error: any) {
        const status = error?.statusCode || 500;
        return res.status(status).json({
            success: false,
            message: error?.message || 'Error al actualizar la prioridad de la etapa.'
        });
    }
});

export const setStageCustomStatus = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const userId = req.user?.userId;
    if (!userId) return res.status(401).json({ message: 'Usuario no autenticado' });

    const stateId = parseInt(req.params.stateId, 10);
    if (isNaN(stateId)) {
        return res.status(400).json({ message: 'ID de etapa inválido' });
    }

    try {
        const result = await productionService.setStageCustomStatus(stateId, userId, req.body?.customStatus ?? null);
        return res.json(result);
    } catch (error: any) {
        const status = error?.statusCode || 500;
        return res.status(status).json({
            success: false,
            message: error?.message || 'Error al actualizar el estado de la etapa.'
        });
    }
});

export const actionApproval = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const { stateId } = req.params;
    const { action, notes, formValues, consecutive, chosenNextAssignee, attachments } = req.body;
    const userId = req.user?.userId;
    if (!userId) return res.status(401).json({ message: 'Usuario no autenticado' });
    const result = await productionService.actionApproval(parseInt(stateId), userId, action, notes, formValues, consecutive, chosenNextAssignee, attachments);
    return res.json(result);
});

export const addApprovalComment = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const userId = req.user?.userId;
    if (!userId) return res.status(401).json({ message: 'Usuario no autenticado' });
    const comment = await productionService.addApprovalComment(parseInt(req.params.stateId), userId, req.body.comment, req.body.attachments);
    return res.status(201).json(comment);
});

export const deleteSubmission = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const adminUserId = req.user?.userId;
    if (!adminUserId) return res.status(401).json({ message: 'Usuario no autenticado' });

    const userRole = (req.user?.role || '').toLowerCase();
    const isAdmin = userRole === 'admin' || userRole === 'administrador';
    if (!isAdmin) {
        return res.status(403).json({ message: 'Solo los administradores pueden eliminar solicitudes' });
    }

    const submissionId = parseInt(req.params.submissionId, 10);
    if (isNaN(submissionId)) {
        return res.status(400).json({ message: 'ID de solicitud inválido' });
    }

    const { reason, comment } = req.body || {};
    const notes = (reason || comment || req.query?.reason || req.query?.comment || '').toString().trim();
    if (!notes) {
        return res.status(400).json({ message: 'El comentario o motivo de eliminación es obligatorio.' });
    }

    await productionService.deleteSubmission(submissionId, adminUserId, notes);
    return res.json({ success: true, message: 'Solicitud eliminada exitosamente' });
});

export const returnSubmissionToStage = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const userId = req.user?.userId;
    if (!userId) return res.status(401).json({ message: 'Usuario no autenticado' });

    const submissionId = parseInt(req.params.submissionId, 10);
    if (isNaN(submissionId)) {
        return res.status(400).json({ message: 'ID de solicitud inválido' });
    }

    const { targetStageId, notes, comment, targetSubmissionId, attachments } = req.body || {};
    const parsedTargetStageId = parseInt(targetStageId, 10);
    if (isNaN(parsedTargetStageId)) {
        return res.status(400).json({ message: 'Debe seleccionar una etapa destino válida.' });
    }

    const cleanNotes = (notes || comment || '').toString().trim();
    if (!cleanNotes) {
        return res.status(400).json({ message: 'Debe ingresar un comentario indicando el motivo por el cual regresa la solicitud a esa etapa.' });
    }

    const parsedTargetSubmissionId = targetSubmissionId ? parseInt(targetSubmissionId, 10) : undefined;
    const result = await productionService.returnSubmissionToStage(
        submissionId,
        userId,
        parsedTargetStageId,
        cleanNotes,
        !isNaN(parsedTargetSubmissionId as number) ? parsedTargetSubmissionId : undefined,
        Array.isArray(attachments) ? attachments : undefined
    );
    return res.json({
        success: true,
        message: 'La solicitud ha sido regresada a la etapa seleccionada exitosamente.',
        submission: result
    });
});

export const reassignSubmissionUser = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const adminUserId = req.user?.userId;
    if (!adminUserId) return res.status(401).json({ success: false, message: 'Usuario no autenticado' });

    const submissionId = parseInt(req.params.submissionId, 10);
    if (isNaN(submissionId)) {
        return res.status(400).json({ success: false, message: 'ID de solicitud inválido' });
    }

    const { targetType, newUserId, reason, stateId } = req.body || {};
    if (targetType !== 'requester' && targetType !== 'assignee') {
        return res.status(400).json({ success: false, message: 'Tipo de reasignación inválido (requester o assignee).' });
    }

    const parsedNewUserId = parseInt(newUserId, 10);
    if (isNaN(parsedNewUserId) || parsedNewUserId <= 0) {
        return res.status(400).json({ success: false, message: 'Debes seleccionar un usuario válido.' });
    }

    const cleanReason = (reason || '').toString().trim();
    if (!cleanReason) {
        return res.status(400).json({ success: false, message: 'El motivo de la reasignación es obligatorio.' });
    }

    const parsedStateId = stateId ? parseInt(stateId, 10) : undefined;
    const result = await productionService.reassignSubmissionUser(
        submissionId,
        adminUserId,
        targetType,
        parsedNewUserId,
        cleanReason,
        parsedStateId && !isNaN(parsedStateId) ? parsedStateId : undefined
    );

    return res.json({
        success: true,
        message: 'Reasignación realizada correctamente.',
        data: result
    });
});

export const cancelSubmission = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
    const userId = req.user?.userId;
    if (!userId) return res.status(401).json({ success: false, message: 'Usuario no autenticado' });

    const submissionId = parseInt(req.params.submissionId, 10);
    if (isNaN(submissionId)) {
        return res.status(400).json({ success: false, message: 'ID de solicitud inválido' });
    }

    const reason = (req.body?.reason || req.body?.notes || '').toString().trim();
    if (!reason) {
        return res.status(400).json({ success: false, message: 'Debes ingresar un motivo para cancelar la solicitud.' });
    }

    await productionService.cancelSubmission(submissionId, userId, reason);
    return res.json({
        success: true,
        message: 'Solicitud cancelada correctamente.'
    });
});


