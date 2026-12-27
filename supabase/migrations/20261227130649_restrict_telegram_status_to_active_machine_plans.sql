CREATE OR REPLACE FUNCTION public.telegram_account_status(p_secret text, p_tg_user bigint)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  link record;
  ends timestamptz;
BEGIN
  IF NOT public.check_bot_secret(p_secret) THEN
    RAISE EXCEPTION 'Not allowed.';
  END IF;

  SELECT l.user_id, p.full_name
    INTO link
  FROM public.telegram_links AS l
  JOIN public.profiles AS p ON p.id = l.user_id
  WHERE l.telegram_user_id = p_tg_user;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('linked', false);
  END IF;

  SELECT max(s.ends_at)
    INTO ends
  FROM public.subscriptions AS s
  JOIN public.machine_plans AS mp ON mp.id = s.plan_id
  JOIN public.products AS product ON product.id = mp.product_id
  WHERE s.user_id = link.user_id
    AND s.status = 'active'
    AND s.ends_at > now()
    AND s.starts_at <= now()
    AND product.kind = 'machine';

  RETURN jsonb_build_object(
    'linked', true,
    'name', link.full_name,
    'active', ends IS NOT NULL,
    'ends_at', ends
  );
END;
$function$;
