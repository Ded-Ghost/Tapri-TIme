/** Tesseract settings shared by the browser scanner and the eval script. */
export const TESSERACT_PARAMS = {
  // 6 = one uniform block of text: keeps each bill row on one line.
  tessedit_pageseg_mode: "6",
  preserve_interword_spaces: "1",
  user_defined_dpi: "300",
} as const;
