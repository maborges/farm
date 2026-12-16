from integracoes.tara.product_context import merge_order_context, product_reference


def test_product_reference_includes_local_id_code_and_description_in_supported_shapes():
    reference = product_reference("deepfarms-product-123", "CAF-01", "Café beneficiado")

    assert reference["produto_id"] == "deepfarms-product-123"
    assert reference["produto_codigo"] == "CAF-01"
    assert reference["produto_descricao"] == "Café beneficiado"
    assert reference["produto"] == {
        "produto_id": "deepfarms-product-123",
        "id": "deepfarms-product-123",
        "external_id": "deepfarms-product-123",
        "codigo_externo": "CAF-01",
        "codigo": "CAF-01",
        "descricao": "Café beneficiado",
    }
    assert reference["carga"]["produto"] == reference["produto"]


def test_context_merge_preserves_existing_values_and_ignores_empty_product_updates() -> None:
    current = {
        "placa": "ABC1D23",
        "produto_id": "deepfarms-product-123",
        "produto": {
            "external_id": "deepfarms-product-123",
            "codigo": "CAF-01",
            "descricao": "Café",
        },
        "carga": {"produto": {"external_id": "deepfarms-product-123"}},
    }
    update = {
        "produto_id": None,
        "produto_codigo": "CAF-02",
        "produto": {"external_id": "", "codigo": "CAF-02", "descricao": None},
        "carga": {"produto": {"external_id": None}},
        "observacoes": "Dados corrigidos",
    }

    merged = merge_order_context(current, update)

    assert merged["placa"] == "ABC1D23"
    assert merged["produto_id"] == "deepfarms-product-123"
    assert merged["produto"]["external_id"] == "deepfarms-product-123"
    assert merged["produto"]["codigo"] == "CAF-02"
    assert merged["produto"]["descricao"] == "Café"
    assert merged["carga"]["produto"]["external_id"] == "deepfarms-product-123"
    assert merged["observacoes"] == "Dados corrigidos"
