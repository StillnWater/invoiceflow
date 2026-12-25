import { Invoice } from '../models/invoice.model.js';
import { Payment } from '../models/payment.model.js';
import { Client } from '../models/client.model.js';
import { generateInvoicePdf } from '../services/pdf.service.js';

export const getInvoicePdf = async (req, res, next) => {
  try {
    const invoice = await Invoice.findById(req.params.id)
      .populate('client')
      .populate('freelancer', 'name email');

    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }

    // Access control
    if (req.user.role === 'FREELANCER' && invoice.freelancer._id.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Access denied' });
    }
    if (req.user.role === 'CLIENT') {
      const clientRecord = await Client.findOne({ user: req.user._id, _id: invoice.client?._id, freelancer: invoice.freelancer?._id });
      if (!clientRecord || invoice.status === 'DRAFT') {
        return res.status(403).json({ message: 'Access denied' });
      }
    }
    // ADMIN can view any invoice PDF

    const payments = await Payment.find({ invoice: invoice._id });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${invoice.number}.pdf"`);

    const pdfDoc = await generateInvoicePdf(invoice, payments, invoice.freelancer);
    pdfDoc.pipe(res);
  } catch (error) {
    next(error);
  }
};