/* Hallmark · component: interval schedule · theme: existing workspace
 * states: default · disabled · loading · error · success
 * pre-emit critique: P5 H4 E5 S5 R5 V4
 */
import { useState } from 'react';
import { Clock3, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Select } from '../ui/select';
import { useUiPreferences } from '../ui/ui-preferences';
import { saveTestSchedule } from '../../lib/api';
import { getErrorMessage } from '../../lib/utils';

export default function BackendSchedule({ test, canWrite, onSaved }) {
  const { language, t } = useUiPreferences();
  const [enabled, setEnabled] = useState(Boolean(test.schedule?.enabled));
  const [hours, setHours] = useState(String(test.schedule?.intervalHours || 1));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setSaving(true); setError('');
    try {
      const result = await saveTestSchedule(test.name, { enabled, intervalHours: Number(hours) });
      onSaved(result.schedule);
      toast.success(t('Zamanlama kaydedildi.'));
    } catch (failure) { setError(getErrorMessage(failure, t('Zamanlama kaydedilemedi.'))); }
    finally { setSaving(false); }
  };
  const options = Array.from({ length: 24 }, (_, index) => ({
    value: String(index + 1),
    label: language === 'en' ? `Every ${index + 1} hour${index ? 's' : ''}` : `${index + 1} saatte bir`,
    translate: false,
  }));
  return <fieldset>
    <legend><Clock3 aria-hidden="true" size={14} /> {t('Schedule · zamanlanmış çalıştırma')}</legend>
    <label className="tests-switch"><input type="checkbox" disabled={!canWrite || saving} checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /><span>{t('Zamanlamayı etkinleştir')}</span></label>
    <div className="be-schedule-controls">
      <Select value={hours} onValueChange={setHours} options={options} disabled={!canWrite || !enabled || saving} ariaLabel={t('Çalıştırma aralığı')} />
      {canWrite ? <Button size="sm" variant="soft" loading={saving} onClick={save}><Save size={14} /> {t('Zamanlamayı kaydet')}</Button> : null}
    </div>
    <p className="account-hint">{t('Testin tamamı kayıtlı ortamıyla çalışır. İlk koşu kaydettikten sonra seçilen aralık dolunca başlar. Sunucu açık olmalıdır; GitHub bağlantısı gerekmez.')}</p>
    <p className="account-hint" aria-live="polite">{test.schedule?.enabled
      ? (language === 'en' ? `Saved: every ${test.schedule.intervalHours} hours` : `Kayıtlı: ${test.schedule.intervalHours} saatte bir`)
      : t('Kayıtlı zamanlama kapalı.')}</p>
    {error ? <p className="form-error" role="alert">{error}</p> : null}
  </fieldset>;
}
