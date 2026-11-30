import express from 'express';
import * as queueController from '../controllers/queueController.js';
import { validate } from '../middleware/validate.js';
import {
  stateParams,
  bookBody,
  checkinBody,
  doctorBody,
  skipBody,
  emergencyBody,
} from '../schemas/queueSchemas.js';

const router = express.Router();

router.get('/state/:doctorId', validate({ params: stateParams }), queueController.getState);
router.post('/book', validate({ body: bookBody }), queueController.bookToken);
router.post('/checkin', validate({ body: checkinBody }), queueController.checkInToken);
router.post('/next', validate({ body: doctorBody }), queueController.callNextPatient);
router.post('/complete', validate({ body: doctorBody }), queueController.completeConsultation);
router.post('/skip', validate({ body: skipBody }), queueController.skipPatient);
router.post('/emergency', validate({ body: emergencyBody }), queueController.insertEmergencyPatient);
router.post('/toggle-pause', validate({ body: doctorBody }), queueController.toggleQueuePause);

export default router;
