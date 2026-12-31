-- Prevent customers from replacing a payment reference while it is awaiting review.
-- Admins can set payment_status to 'rejected' or 'unpaid' to permit a corrected submission.
CREATE OR REPLACE FUNCTION public.submit_order_payment_reference(p_order_id bigint, p_phone text, p_reference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
    v_order public.orders%ROWTYPE;
    v_reference text;
    v_phone text;
BEGIN
    v_reference := left(trim(coalesce(p_reference, '')), 100);
    v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');

    IF p_order_id IS NULL OR p_order_id <= 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'شناسه سفارش معتبر نیست.');
    END IF;

    IF length(v_reference) < 4 THEN
        RETURN jsonb_build_object('success', false, 'error', 'کد پیگیری معتبر نیست.');
    END IF;

    SELECT *
      INTO v_order
      FROM public.orders
     WHERE id = p_order_id
       AND regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') = v_phone
     FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'سفارش با این شماره تماس پیدا نشد.');
    END IF;

    IF v_order.payment_status = 'paid' THEN
        RETURN jsonb_build_object('success', false, 'error', 'پرداخت این سفارش قبلاً تأیید شده است.');
    END IF;

    IF v_order.payment_status = 'pending_review' THEN
        RETURN jsonb_build_object('success', false, 'error', 'کد پرداخت این سفارش ثبت شده و در انتظار بررسی است. برای اصلاح آن با پشتیبانی تماس بگیرید.');
    END IF;

    UPDATE public.orders
       SET payment_reference = v_reference,
           payment_status = 'pending_review',
           payment_submitted_at = now()
     WHERE id = p_order_id;

    RETURN jsonb_build_object('success', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_order_payment_reference(bigint, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_order_payment_reference(bigint, text, text) TO service_role;
