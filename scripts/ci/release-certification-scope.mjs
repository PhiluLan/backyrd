// Routing is conservative for clients/shared boundaries and changes to CI itself.
// The backend profile is an artifact scope, never an exemption from SQL/RLS gates.
export function releaseCertificationScope(flags) {
  const full = flags.mobile || flags.shared || flags.workflowChange || flags.pipelineControl;
  return full ? { deliveryTarget: 'IOS_OTA', certificationProfile: 'FULL' }
    : { deliveryTarget: 'PRODUCT', certificationProfile: 'BACKEND' };
}
