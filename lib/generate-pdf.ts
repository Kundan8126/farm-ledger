import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

// Define interface matching your Transaction type
interface Transaction {
  _id: string;
  type: string;
  amount: number;
  description: string;
  workerId: { name: string } | null;
  farmId: { name: string } | null;
  billImageUrl: string | null;
  date: string;
  createdBy: { name: string };
}

interface GeneratePDFProps {
  transactions: Transaction[];
  filters: {
    startDate: string;
    endDate: string;
    workerName?: string;
  };
  summary: {
    totalDebit: number;
    totalCredit: number;
    netBalance: number;
  };
}

// Helper to convert URL to Base64 (Required for PDF)
const getBase64ImageFromURL = (url: string): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.setAttribute('crossOrigin', 'anonymous');
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        const dataURL = canvas.toDataURL('image/jpeg');
        resolve(dataURL);
      } else {
        resolve('');
      }
    };
    img.onerror = () => {
      resolve(''); 
    };
    img.src = url;
  });
};

export const generateLedgerPDF = async ({ transactions, filters, summary }: GeneratePDFProps) => {
  const doc = new jsPDF();

  // --- 1. FORMATTERS ---
  const formatCurrency = (amount: number) => {
    return `Rs. ${amount.toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString('en-IN');
  };

  const getBillStatus = (url: string | null | undefined) => {
    if (!url || typeof url !== 'string') return 'Without Bill';
    const cleanUrl = url.trim();
    if (cleanUrl === '' || cleanUrl === 'null' || cleanUrl === 'undefined') return 'Without Bill';
    return 'With Bill (See Below)';
  };

  const pageWidth = doc.internal.pageSize.width;
  const pageHeight = doc.internal.pageSize.height;
  
  // --- 2. HEADER ---
  doc.setFontSize(22);
  doc.setTextColor(40, 40, 40);
  doc.setFont('helvetica', 'bold');
  doc.text('FARM EXPENSE LEDGER', pageWidth / 2, 20, { align: 'center' });

  doc.setFontSize(10);
  doc.setTextColor(100, 100, 100);
  doc.setFont('helvetica', 'normal');
  doc.text(`Generated: ${new Date().toLocaleString('en-IN')}`, pageWidth - 15, 10, { align: 'right' });

  doc.setDrawColor(200, 200, 200);
  doc.line(15, 25, pageWidth - 15, 25);

  // --- 3. FILTER CONTEXT ---
  doc.setTextColor(60, 60, 60);
  doc.setFontSize(12);
  doc.text(`Worker Name:  ${filters.workerName || 'All Workers'}`, 15, 35);
  
  const dateRangeText = filters.startDate && filters.endDate 
    ? `${formatDate(filters.startDate)}  to  ${formatDate(filters.endDate)}` 
    : 'All Time';
  doc.text(`Statement Period:  ${dateRangeText}`, 15, 42);

  // --- 4. PREPARE DATA ---
  const sortedTxns = [...transactions].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const debitList = sortedTxns.filter(t => t.type === 'DEBIT');
  const creditList = sortedTxns.filter(t => t.type === 'CREDIT');

  // Pre-load images
  const debitListWithImages = await Promise.all(debitList.map(async (t) => {
    let base64Img = '';
    const status = getBillStatus(t.billImageUrl);
    if (status.includes('With Bill') && t.billImageUrl) {
      base64Img = await getBase64ImageFromURL(t.billImageUrl);
    }
    return { ...t, base64Img, billStatusText: status };
  }));

  let finalY = 50;

  // --- 5. DEBIT TABLE ---
  if (debitListWithImages.length > 0) {
    doc.setFontSize(14);
    doc.setTextColor(220, 38, 38);
    doc.setFont('helvetica', 'bold');
    doc.text('DEBIT (Given to Worker)', 15, finalY);
    
    autoTable(doc, {
      startY: finalY + 5,
      head: [['Date', 'Farm', 'Description', 'Bill Status', 'Amount']],
      body: debitListWithImages.map(t => [
        formatDate(t.date),
        t.farmId?.name || '-',
        t.description,
        t.billStatusText, 
        formatCurrency(t.amount)
      ]),
      theme: 'grid',
      headStyles: { fillColor: [220, 38, 38], textColor: 255, halign: 'center' },
      styles: { fontSize: 10, cellPadding: 3, textColor: 50 },
      columnStyles: {
        0: { cellWidth: 30 },
        3: { cellWidth: 40, halign: 'center' },
        4: { halign: 'right', fontStyle: 'bold', cellWidth: 40 }
      },
    });

    finalY = (doc as any).lastAutoTable.finalY + 15;
  }

  // --- 6. CREDIT TABLE ---
  if (creditList.length > 0) {
    doc.setFontSize(14);
    doc.setTextColor(22, 163, 74);
    doc.setFont('helvetica', 'bold');
    doc.text('CREDIT (Work Done / Income)', 15, finalY);

    autoTable(doc, {
      startY: finalY + 5,
      head: [['Date', 'Farm', 'Description', 'Amount']],
      body: creditList.map(t => [
        formatDate(t.date),
        t.farmId?.name || '-',
        t.description,
        formatCurrency(t.amount)
      ]),
      theme: 'grid',
      headStyles: { fillColor: [22, 163, 74], textColor: 255, halign: 'center' },
      styles: { fontSize: 10, cellPadding: 3, textColor: 50 },
      columnStyles: {
        0: { cellWidth: 30 },
        3: { halign: 'right', fontStyle: 'bold', cellWidth: 40 }
      },
    });

    finalY = (doc as any).lastAutoTable.finalY + 20;
  }

  // --- 7. SUMMARY TABLE ---
  if (finalY > doc.internal.pageSize.height - 60) {
    doc.addPage();
    finalY = 20;
  }

  const isPayable = summary.netBalance >= 0;
  const netColor = isPayable ? [22, 163, 74] : [220, 38, 38]; 

  autoTable(doc, {
    startY: finalY,
    margin: { left: pageWidth - 100 }, 
    head: [['Summary', 'Amount']],
    body: [
      ['Total Debit', formatCurrency(summary.totalDebit)],
      ['Total Credit', formatCurrency(summary.totalCredit)],
      [
        { content: 'NET PAYABLE', styles: { fontStyle: 'bold', fontSize: 11 } }, 
        { content: formatCurrency(Math.abs(summary.netBalance)), styles: { fontStyle: 'bold', fontSize: 12, textColor: netColor as any } }
      ]
    ],
    theme: 'grid',
    headStyles: { fillColor: [60, 60, 60], halign: 'center', fontStyle: 'bold' },
    styles: { fontSize: 10, cellPadding: 4 },
    columnStyles: {
      0: { cellWidth: 45, fontStyle: 'bold' },
      1: { cellWidth: 40, halign: 'right' }
    }
  });

  finalY = (doc as any).lastAutoTable.finalY + 8;
  doc.setFontSize(10);
  doc.setTextColor(100, 100, 100);
  doc.setFont('helvetica', 'italic');
  const statusText = isPayable 
    ? "(You need to PAY the worker)" 
    : "(Worker needs to PAY you)";
  doc.text(statusText, pageWidth - 15, finalY, { align: 'right' });

  // --- 8. BILL ATTACHMENTS (APPENDIX) ---
  const txnsWithImages = debitListWithImages.filter(t => t.base64Img);

  if (txnsWithImages.length > 0) {
    doc.addPage();
    let imgY = 20;

    doc.setFontSize(16);
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.text('APPENDIX: ATTACHED BILLS', pageWidth / 2, imgY, { align: 'center' });
    imgY += 15;

    for (const txn of txnsWithImages) {
      // Check if we need a new page
      if (imgY + 100 > pageHeight) {
        doc.addPage();
        imgY = 20;
      }

      // Bill Header
      doc.setFontSize(11);
      doc.setTextColor(60, 60, 60);
      doc.setFont('helvetica', 'bold');
      doc.text(`Bill for: ${txn.description}`, 15, imgY);
      doc.setFont('helvetica', 'normal');
      doc.text(`Date: ${formatDate(txn.date)}   |   Amount: ${formatCurrency(txn.amount)}`, 15, imgY + 6);

      // Draw Image
      // We calculate aspect ratio to fit within a 150mm wide x 100mm high box
      const props = doc.getImageProperties(txn.base64Img);
      const originalRatio = props.width / props.height;
      
      const maxWidth = 150;
      const maxHeight = 100;
      
      let printWidth = maxWidth;
      let printHeight = maxWidth / originalRatio;

      if (printHeight > maxHeight) {
        printHeight = maxHeight;
        printWidth = maxHeight * originalRatio;
      }

      doc.addImage(txn.base64Img, 'JPEG', 15, imgY + 10, printWidth, printHeight);
      
      imgY += printHeight + 25; // Space for next bill
    }
  }

  const fileName = `Farm_Ledger_${filters.workerName || 'All'}.pdf`;
  doc.save(fileName);
};