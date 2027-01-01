-- Return the fields already rendered by the customer tracking page.
-- Keep the result limited to customer-safe order details.
CREATE OR REPLACE FUNCTION public.customer_track_order(p_order_code text, p_phone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_order public.orders%rowtype;
    v_phone text;
    v_code text;
BEGIN
    v_code := regexp_replace(
        translate(
            coalesce(p_order_code, ''),
            '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
            '01234567890123456789'
        ),
        '[[:space:]]', '', 'g'
    );

    IF v_code !~ ('^[0-9]{4}[0-9]{2,9}' || chr(36)) THEN
        RETURN jsonb_build_object('success', false, 'error', 'کد سفارش معتبر نیست.');
    END IF;

    v_phone := regexp_replace(
        translate(
            coalesce(p_phone, ''),
            '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
            '01234567890123456789'
        ),
        '[^0-9]', '', 'g'
    );

    IF length(v_phone) < 7 OR length(v_phone) > 15 THEN
        RETURN jsonb_build_object('success', false, 'error', 'شماره موبایل معتبر نیست.');
    END IF;

    SELECT * INTO v_order
    FROM public.orders
    WHERE order_code = v_code
      AND regexp_replace(
          translate(
              coalesce(phone, ''),
              '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
              '01234567890123456789'
          ),
          '[^0-9]', '', 'g'
      ) = v_phone;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'سفارشی با این کد سفارش و موبایل پیدا نشد.');
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'order_id', v_order.id,
        'order_code', v_order.order_code,
        'status', v_order.status,
        'payment_status', v_order.payment_status,
        'total_amount', v_order.total_amount,
        'tracking_number', v_order.tracking_number,
        'shipped_at', v_order.shipped_at,
        'shipping_provider', v_order.shipping_provider,
        'created_at', v_order.created_at
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.customer_track_order(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_track_order(text, text) TO service_role;
 THEN
        RETURN jsonb_build_object('success', false, 'error', 'کد سفارش معتبر نیست.');
    END IF;

    v_phone := regexp_replace(
        translate(
            coalesce(p_phone, ''),
            '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
            '01234567890123456789'
        ),
        '[^0-9]', '', 'g'
    );

    IF length(v_phone) < 7 OR length(v_phone) > 15 THEN
        RETURN jsonb_build_object('success', false, 'error', 'شماره موبایل معتبر نیست.');
    END IF;

    SELECT * INTO v_order
    FROM public.orders
    WHERE order_code = v_code
      AND regexp_replace(
          translate(
              coalesce(phone, ''),
              '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
              '01234567890123456789'
          ),
          '[^0-9]', '', 'g'
      ) = v_phone;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'سفارشی با این کد سفارش و موبایل پیدا نشد.');
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'order_id', v_order.id,
        'order_code', v_order.order_code,
        'status', v_order.status,
        'payment_status', v_order.payment_status,
        'total_amount', v_order.total_amount,
        'tracking_number', v_order.tracking_number,
        'shipped_at', v_order.shipped_at,
        'shipping_provider', v_order.shipping_provider,
        'created_at', v_order.created_at
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.customer_track_order(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_track_order(text, text) TO service_role;
 THEN
        RETURN jsonb_build_object('success', false, 'error', 'کد سفارش معتبر نیست.');
    END IF;

    v_phone := regexp_replace(
        translate(
            coalesce(p_phone, ''),
            '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
            '01234567890123456789'
        ),
        '[^0-9]', '', 'g'
    );

    IF length(v_phone) < 7 OR length(v_phone) > 15 THEN
        RETURN jsonb_build_object('success', false, 'error', 'شماره موبایل معتبر نیست.');
    END IF;

    SELECT * INTO v_order
    FROM public.orders
    WHERE order_code = v_code
      AND regexp_replace(
          translate(
              coalesce(phone, ''),
              '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
              '01234567890123456789'
          ),
          '[^0-9]', '', 'g'
      ) = v_phone;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'سفارشی با این کد سفارش و موبایل پیدا نشد.');
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'order_id', v_order.id,
        'order_code', v_order.order_code,
        'status', v_order.status,
        'payment_status', v_order.payment_status,
        'total_amount', v_order.total_amount,
        'tracking_number', v_order.tracking_number,
        'shipped_at', v_order.shipped_at,
        'shipping_provider', v_order.shipping_provider,
        'created_at', v_order.created_at
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.customer_track_order(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_track_order(text, text) TO service_role;
 THEN
        RETURN jsonb_build_object('success', false, 'error', 'کد سفارش معتبر نیست.');
    END IF;

    v_phone := regexp_replace(
        translate(
            coalesce(p_phone, ''),
            '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
            '01234567890123456789'
        ),
        '[^0-9]', '', 'g'
    );

    IF length(v_phone) < 7 OR length(v_phone) > 15 THEN
        RETURN jsonb_build_object('success', false, 'error', 'شماره موبایل معتبر نیست.');
    END IF;

    SELECT * INTO v_order
    FROM public.orders
    WHERE order_code = v_code
      AND regexp_replace(
          translate(
              coalesce(phone, ''),
              '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
              '01234567890123456789'
          ),
          '[^0-9]', '', 'g'
      ) = v_phone;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'سفارشی با این کد سفارش و موبایل پیدا نشد.');
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'order_id', v_order.id,
        'order_code', v_order.order_code,
        'status', v_order.status,
        'payment_status', v_order.payment_status,
        'total_amount', v_order.total_amount,
        'tracking_number', v_order.tracking_number,
        'shipped_at', v_order.shipped_at,
        'shipping_provider', v_order.shipping_provider,
        'created_at', v_order.created_at
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.customer_track_order(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_track_order(text, text) TO service_role;
