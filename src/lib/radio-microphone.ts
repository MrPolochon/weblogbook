/** Acquire only after the user selects a transmitting mode. */
export async function requestRadioMicrophone(deviceId = '', isCurrent = () => true): Promise<{ stream: MediaStream; usedDefault: boolean }> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Accès au microphone indisponible. Ouvre le site en HTTPS dans un navigateur compatible.');
  }
  const device = deviceId ? { deviceId: { exact: deviceId } } : {};
  const attempts: MediaStreamConstraints[] = [
    { audio: { ...device, echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }, video: false },
    { audio: deviceId ? device : true, video: false },
    ...(deviceId ? [{ audio: true, video: false }] : []),
  ];
  for (let index = 0; index < attempts.length; index++) {
    if (!isCurrent()) throw new DOMException('Activation annulée.', 'AbortError');
    try {
      const stream = await navigator.mediaDevices.getUserMedia(attempts[index]);
      if (!isCurrent()) {
        stream.getTracks().forEach(track => track.stop());
        throw new DOMException('Activation annulée.', 'AbortError');
      }
      if (!stream.getAudioTracks().length) {
        stream.getTracks().forEach(track => track.stop());
        throw new DOMException('Aucune piste audio disponible.', 'NotFoundError');
      }
      return { stream, usedDefault: Boolean(deviceId) && attempts[index].audio === true };
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      if (!['OverconstrainedError', 'NotFoundError'].includes(name) || index === attempts.length - 1) throw error;
      // A disconnected device cannot be restored by removing audio processing hints.
      if (name === 'NotFoundError' && deviceId) index = attempts.length - 2;
    }
  }
  throw new Error('Microphone indisponible.');
}

export function radioMicrophoneError(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Accès au microphone refusé. Autorise le micro pour ce site dans le navigateur et dans les paramètres de confidentialité de ton appareil, puis réessaie.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'Aucun microphone utilisable. Branche ou reconnecte ton micro, puis choisis « Microphone par défaut » et réessaie.';
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'Impossible d’ouvrir le microphone. Vérifie qu’une autre application ne le bloque pas en mode exclusif, puis réessaie.';
  }
  return error instanceof Error ? `Microphone indisponible : ${error.message}` : 'Microphone indisponible.';
}
